using System.Buffers;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Text.Json;
using ClaudeOffice.Hooks;

namespace ClaudeOffice.Monitoring;

/// <summary>
/// Claude Code 대화 기록 폴더(~/.claude/projects)를 주기적으로 훑어 세션 상태를 갱신하고,
/// 화면에 그릴 스냅샷(JSON)이 바뀌면 <see cref="SnapshotChanged"/>로 알린다.
///
/// FileSystemWatcher 대신 폴링을 쓰는 이유: 기록 파일은 Claude Code가 쉬지 않고 덧붙여 쓰는 중이라
/// 변경 알림이 몰리거나 빠지기 쉽고, 필요한 정보는 "파일 길이가 늘었는가"와 "어디까지 읽었는가"뿐이다.
/// 모든 상태는 감시 루프 스레드 하나에서만 만진다.
/// </summary>
public sealed class TranscriptWatcher : IDisposable
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromMilliseconds(700);
    private const int DiscoverEveryTicks = 4;                          // 새 파일 찾기는 약 3초마다

    /// <summary>기본 표시 기간: 마지막 대화가 이보다 오래된 세션은 사무실에 띄우지 않는다(화면 설정 "표시 기간"으로 바꿈).</summary>
    public static readonly TimeSpan DefaultWindow = TimeSpan.FromHours(12);

    /// <summary>처음 보는 파일은 끝부분만 읽는다(수십 MB짜리 기록도 있다). 이름표 줄은 기록 중간중간 반복되므로 끝부분에도 있다.</summary>
    private const long InitialTailBytes = 2L * 1024 * 1024;

    /// <summary>한 번에 이보다 많이 늘었으면 앞부분은 건너뛴다(이미지 첨부 등).</summary>
    private const long MaxReadBytes = 16L * 1024 * 1024;

    /// <summary>훅 이벤트가 왔는데 그 세션(인턴)의 기록 파일을 아직 못 찾았으면 이만큼 다시 시도한다.</summary>
    private static readonly TimeSpan HookBacklogKeep = TimeSpan.FromSeconds(30);

    /// <summary>인턴 기록 파일은 약 3초마다 찾으므로, 인턴에서 난 이벤트는 그 인턴이 보일 때까지 이만큼 기다린다.</summary>
    private static readonly TimeSpan InternWait = TimeSpan.FromSeconds(10);

    private readonly string _root;
    private readonly Dictionary<string, TranscriptState> _states = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentQueue<HookEvent> _hookQueue = new();
    private readonly ConcurrentQueue<McpUpdateEvent> _mcpQueue = new();
    private readonly ConcurrentQueue<(string Sid, string Text)> _virtualInstructionQueue = new();
    private readonly List<HookEvent> _hookBacklog = new();
    private HookServer? _hookServer;
    private bool _hooksInstalled;
    private volatile bool _hookCheckNow;
    private long _windowTicks = DefaultWindow.Ticks;   // 화면 설정이 UI 스레드에서 바꾸므로 Interlocked 로 읽고 쓴다
    private volatile bool _discoverNow;
    private volatile bool _reparseNow;
    private CancellationTokenSource? _cts;
    private volatile string? _lastSnapshot;
    private volatile Dictionary<string, string> _paths = new();   // 화면 스레드에서 읽으므로 고치지 않고 통째로 바꾼다
    private string? _lastBody;

    public TranscriptWatcher(string root) => _root = root;

    /// <summary>스냅샷(JSON)이 바뀔 때마다 감시 스레드에서 호출된다.</summary>
    public event Action<string>? SnapshotChanged;

    public string? LastSnapshot => _lastSnapshot;

    /// <summary>세션의 기록 파일 경로. 목록에 있는 일반 세션이 아니면 null(화면이 보낸 ID 로 아무 파일이나 읽지 않게).</summary>
    public string? TranscriptPathOf(string sid) => _paths.GetValueOrDefault(sid);
    public string Root => _root;

    /// <summary>Claude Code 설정 폴더(~/.claude, CLAUDE_CONFIG_DIR 이 있으면 그곳).</summary>
    public static string ConfigDir()
    {
        var cfg = Environment.GetEnvironmentVariable("CLAUDE_CONFIG_DIR");
        return !string.IsNullOrWhiteSpace(cfg)
            ? cfg
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".claude");
    }

    public static string DefaultRoot() => Path.Combine(ConfigDir(), "projects");

    /// <summary>훅 수신기를 붙인다. 받은 이벤트는 감시 스레드에서 다음 틱에 반영한다. Start 전에 부를 것.</summary>
    internal void AttachHooks(HookServer server)
    {
        _hookServer = server;
        server.Received += _hookQueue.Enqueue;
        server.McpUpdated += _mcpQueue.Enqueue;
        server.McpInstructionQueued += ApplyVirtualInstruction;
        server.OfficeSummaryProvider = () => _lastSnapshot ?? "{}";
    }

    /// <summary>훅을 넣거나 뺀 직후 설치 상태를 바로 다시 읽게 한다.</summary>
    internal Remote.RemoteHub? Remote { get; set; }
    internal IEnumerable<TranscriptState> States => _states.Values;

    /// <summary>직원별 누적과 연속 출근을 주는 장부.</summary>
    internal YearLedger? Ledger { get; set; }
    internal Habits? Habits { get; set; }
    private readonly CommitLog _commits = new();

    /// <summary>훅을 넣거나 뺀 직후 설치 상태를 바로 다시 읽게 한다.</summary>
    public void RefreshHookStatus() => _hookCheckNow = true;

    /// <summary>표시 기간: 마지막 대화가 이 안에 있는 세션만 사무실에 띄운다.</summary>
    public TimeSpan Window => TimeSpan.FromTicks(Interlocked.Read(ref _windowTicks));

    public void SetWindow(TimeSpan window)
    {
        if (Interlocked.Exchange(ref _windowTicks, window.Ticks) != window.Ticks)
            _discoverNow = true;   // 늘렸으면 더 오래된 기록 파일을 3초 기다리지 않고 바로 찾아 들인다
    }

    /// <summary>
    /// 화면 언어를 바꿨을 때: 말풍선·최근 작업 문구는 읽을 때 만들어 쌓아 두므로, 기록 파일을 처음처럼 다시 읽어 새 언어로 만든다.
    /// (그대로 두면 쉬는 직원의 "대기 중" 같은 문구가 다음 일을 할 때까지 예전 언어로 남는다)
    /// </summary>
    public void Reparse() => _reparseNow = true;

    /// <summary>가상 세션(외부 AI / MCP)에 전송된 지시를 캐릭터 말풍선 및 상태에 즉시 반영한다.</summary>
    public void ApplyVirtualInstruction(string sid, string text)
    {
        if (!string.IsNullOrWhiteSpace(sid) && !string.IsNullOrWhiteSpace(text))
        {
            _virtualInstructionQueue.Enqueue((sid, text.Trim()));
        }
    }

    public void Start()
    {
        if (_cts != null) return;
        _cts = new CancellationTokenSource();
        var ct = _cts.Token;
        _ = Task.Run(() => LoopAsync(ct));
    }

    public void Dispose()
    {
        if (_hookServer != null)
        {
            _hookServer.Received -= _hookQueue.Enqueue;
            _hookServer.McpUpdated -= _mcpQueue.Enqueue;
            _hookServer.McpInstructionQueued -= ApplyVirtualInstruction;
        }
        try { _cts?.Cancel(); } catch { }
        try { _cts?.Dispose(); } catch { }
    }

    private async Task LoopAsync(CancellationToken ct)
    {
        using var timer = new PeriodicTimer(PollInterval);
        int tick = 0;
        do
        {
            try
            {
                if (_reparseNow)
                {
                    _reparseNow = false;
                    ResetStates();
                }
                bool discoverTick = tick++ % DiscoverEveryTicks == 0 || _discoverNow;
                if (discoverTick)
                {
                    _discoverNow = false;
                    Discover();
                }
                if (_hookServer != null && (discoverTick || _hookCheckNow))
                {
                    _hookCheckNow = false;
                    _hooksInstalled = HookSetup.IsInstalled();
                }
                Poll();
                var now = DateTime.UtcNow;
                ApplyHooks(now);   // 기록 파일을 읽은 뒤에 해야 승인 요청을 그 도구 호출과 짝지을 수 있다
                ApplyMcpUpdates(now); // Claude 데스크톱 앱 MCP 도구로 들어온 상태 반영

                _commits.Refresh(_states.Values);
                var json = SnapshotBuilder.Build(_states.Values, now, Window, HookStatus(), Ledger, Habits?.Top, _commits.Latest);
                var comma = json.IndexOf(',');
                var body = comma >= 0 ? json[comma..] : json;   // 맨 앞 "now" 시각만 바뀐 것은 내용이 바뀐 게 아니다
                if (!string.Equals(body, _lastBody, StringComparison.Ordinal))
                {
                    _lastBody = body;
                    var paths = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    foreach (var s in _states.Values)
                        if (s.ParentId == null && !s.IsVirtual) paths[s.Id] = s.FilePath;
                    _paths = paths;
                    _lastSnapshot = json;
                    SnapshotChanged?.Invoke(json);
                }
            }
            catch (Exception ex)
            {
                Debug.WriteLine($"[ClaudeOffice] 감시 중 오류: {ex}");
            }
        }
        while (await WaitTick(timer, ct));
    }

    private static async Task<bool> WaitTick(PeriodicTimer timer, CancellationToken ct)
    {
        try { return await timer.WaitForNextTickAsync(ct); }
        catch (OperationCanceledException) { return false; }
    }

    // ───────────────────────── 훅 ─────────────────────────

    private void ApplyHooks(DateTime now)
    {
        while (_hookQueue.TryDequeue(out var ev)) _hookBacklog.Add(ev);
        _hookBacklog.RemoveAll(ev => TryApply(ev, now) || now - ev.Utc > HookBacklogKeep);
        foreach (var s in _states.Values) HookApplier.Settle(s, now);
        Remote?.SettleApprovals(_states.Values);
    }

    /// <summary>훅 이벤트를 해당 세션(또는 인턴)에 반영한다. 그 기록 파일을 아직 못 찾았으면 false → 다음 틱에 다시.</summary>
    private bool TryApply(HookEvent ev, DateTime now)
    {
        var session = _states.Values.FirstOrDefault(s => s.ParentId == null && s.Id.Equals(ev.SessionId, StringComparison.OrdinalIgnoreCase));
        if (session is null) return false;

        var interns = _states.Values.Where(s => s.ParentId != null && s.ParentId.Equals(session.Id, StringComparison.OrdinalIgnoreCase)).ToList();
        var target = session;
        if (ev.AgentId != null)
        {
            var intern = interns.FirstOrDefault(s => s.Id.Equals(ev.AgentId, StringComparison.OrdinalIgnoreCase));
            if (intern is null && now - ev.Utc < InternWait) return false;
            target = intern ?? session;   // 끝내 못 찾으면 세션에라도 표시(사람이 응답할 곳은 어차피 그 세션 창)
        }

        HookApplier.Apply(session, target, interns, ev);
        return true;
    }

    private void ApplyMcpUpdates(DateTime now)
    {
        while (_virtualInstructionQueue.TryDequeue(out var inst))
        {
            var target = _states.Values.FirstOrDefault(x => x.Id.Equals(inst.Sid, StringComparison.OrdinalIgnoreCase));
            if (target != null)
            {
                target.LastPrompt = inst.Text;
                target.NoNews = false;
                target.BaseText = L.T("지시 수신: ", "Instruction: ") + inst.Text;
                target.AiTitle = inst.Text;
                target.BaseActivity = Activity.Working;
                target.BaseIcon = target.Entrypoint switch
                {
                    "gemini" or "antigravity" => "✨",
                    "chatgpt" => "🟢",
                    "cursor" => "⚡",
                    "windsurf" => "🏄",
                    "deepseek" => "🐬",
                    _ => "💻"
                };
                target.FileWriteUtc = now;
                target.LastEventUtc = now;
                target.BaseSinceUtc = now;
                target.Recent.Add(new LogItem(now, "📨", L.T("사용자 지시: ", "User instruction: ") + inst.Text));
                while (target.Recent.Count > TranscriptState.RecentMax) target.Recent.RemoveAt(0);
            }
        }
        while (_mcpQueue.TryDequeue(out var ev)) ApplyMcp(_states, ev);
    }

    /// <summary>외부 AI 의 소식 한 건을 파견 직원에게 반영한다(없으면 앉힌다).</summary>
    internal static void ApplyMcp(Dictionary<string, TranscriptState> states, McpUpdateEvent ev)
    {
        var proj = !string.IsNullOrWhiteSpace(ev.ProjectName) ? ev.ProjectName.Trim() : "Claude Desktop";
        var sess = !string.IsNullOrWhiteSpace(ev.SessionName) ? ev.SessionName.Trim() : "프로젝트";
        var provider = !string.IsNullOrWhiteSpace(ev.AiProvider) ? ev.AiProvider.Trim().ToLowerInvariant() : "claude-desktop";
        var key = "virtual:mcp:" + provider + ":" + proj.ToLowerInvariant() + ":" + sess.ToLowerInvariant();
        var id = "mcp_" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(key)))[..8].ToLowerInvariant();

        if (!states.TryGetValue(key, out var s))
        {
            // 같은 AI 플랫폼(provider)으로 이미 출근해 있는 가상 직원이 있으면 중복 생성하지 않고 해당 직원을 갱신한다
            var existing = states.Values.FirstOrDefault(x => (x.IsVirtual || x.Id.StartsWith("mcp_", StringComparison.OrdinalIgnoreCase)) && string.Equals(x.Entrypoint, provider, StringComparison.OrdinalIgnoreCase));
            if (existing != null)
            {
                if (ev.SeatOnly) return;   // 이미 앉아 있다
                s = existing;
            }
            else
            {
                s = new TranscriptState(key, id, null)
                {
                    IsVirtual = true,
                    StartedUtc = ev.Utc,
                    Seen = true,
                    Entrypoint = provider,
                    Cwd = proj,
                    CustomTitle = sess,
                    NoNews = ev.SeatOnly,
                };
                states[key] = s;
            }
        }
        else
        {
            if (ev.SeatOnly) return;
            s.Entrypoint = provider;
        }
        if (!ev.SeatOnly) s.NoNews = false;

        s.FileWriteUtc = ev.Utc;
        s.LastEventUtc = ev.Utc;
        s.CustomTitle = sess;
        s.Cwd = proj;

        var actStr = ev.Status?.Trim().ToLowerInvariant() ?? "working";
        var (act, icon) = actStr switch
        {
            "thinking" => (Activity.Thinking, "🧠"),
            "idle" => (Activity.Idle, provider switch
            {
                "gemini" or "antigravity" => "✨",
                "chatgpt" => "🟢",
                "cursor" => "⚡",
                "windsurf" => "🏄",
                "deepseek" => "🐬",
                _ => "☕"
            }),
            "done" or "completed" => (Activity.Idle, "✅"),
            _ => (Activity.Working, provider switch
            {
                "gemini" or "antigravity" => "✨",
                "chatgpt" => "🟢",
                "cursor" => "⚡",
                "windsurf" => "🏄",
                "deepseek" => "🐬",
                _ => "💻"
            }),
        };

        s.BaseActivity = act;
        s.BaseIcon = icon;
        var text = !string.IsNullOrWhiteSpace(ev.Message)
            ? ev.Message.Trim()
            : (act == Activity.Working ? L.T("작업 중", "Working") : L.T("대기 중", "Standing by"));
        s.BaseText = text;
        s.BaseSinceUtc = ev.Utc;

        if (!string.IsNullOrWhiteSpace(ev.Message))
        {
            s.AiTitle = ev.Message.Trim();
            s.Recent.Add(new LogItem(ev.Utc, icon, ev.Message.Trim()));
            while (s.Recent.Count > TranscriptState.RecentMax) s.Recent.RemoveAt(0);
        }
        if (!string.IsNullOrWhiteSpace(ev.Detail))
        {
            s.LastReply = ev.Detail.Trim();
            s.Recent.Add(new LogItem(ev.Utc, "💬", ev.Detail.Trim()));
            while (s.Recent.Count > TranscriptState.RecentMax) s.Recent.RemoveAt(0);
        }
        else if (!string.IsNullOrWhiteSpace(ev.Message))
        {
            s.LastReply = ev.Message.Trim();
        }
    }

    private HooksDto? HookStatus()
    {
        if (_hookServer is null) return null;   // 훅을 쓰지 않는 실행(점검 도구 등)
        var last = _hookServer.LastReceivedUtc;
        var state = !_hooksInstalled ? "off" : _hookServer.Listening ? "on" : "error";
        return new HooksDto(state, _hookServer.Error, SnapshotBuilder.Ms(last));
    }

    // ───────────────────────── 파일 찾기 ─────────────────────────

    private void Discover()
    {
        var cutoff = DateTime.UtcNow - Window;
        if (Directory.Exists(_root))
        {
            foreach (var projDir in SafeDirs(_root))
                foreach (var fi in SafeFileInfos(projDir, "*.jsonl"))
                    Track(fi, null, cutoff);

            // 인턴(서브에이전트)은 사무실에 있는 세션 것만 찾는다: <프로젝트>\<세션ID>\subagents\agent-*.jsonl
            foreach (var s in _states.Values.Where(x => x.ParentId == null && !string.IsNullOrEmpty(x.FilePath)).ToList())
            {
                var dir = Path.GetDirectoryName(s.FilePath);
                if (string.IsNullOrEmpty(dir)) continue;
                var subDir = Path.Combine(dir, s.Id, "subagents");
                if (!Directory.Exists(subDir)) continue;
                foreach (var fi in SafeFileInfos(subDir, "agent-*.jsonl"))
                    Track(fi, s.Id, cutoff);
            }
        }

        DiscoverAntigravity(cutoff);

        // 지워졌거나 오래된 파일, 소속 세션이 사라진 인턴은 정리 (가상 세션은 파일 검사 제외)
        var sessionIds = _states.Values.Where(x => x.ParentId == null).Select(x => x.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var stale = _states
            .Where(kv => (!kv.Value.IsVirtual && (!File.Exists(kv.Key) || kv.Value.FileWriteUtc < cutoff))
                         || (kv.Value.ParentId != null && !sessionIds.Contains(kv.Value.ParentId)))
            .Select(kv => kv.Key)
            .ToList();
        foreach (var key in stale) _states.Remove(key);
    }

    private void Track(FileInfo fi, string? parentId, DateTime cutoff)
    {
        var file = fi.FullName;
        if (_states.ContainsKey(file)) return;
        if (fi.LastWriteTimeUtc < cutoff) return;

        var name = Path.GetFileNameWithoutExtension(file);
        var id = parentId != null && name.StartsWith("agent-", StringComparison.OrdinalIgnoreCase) ? name["agent-".Length..] : name;
        var s = new TranscriptState(file, id, parentId)
        {
            StartedUtc = fi.CreationTimeUtc,
            FileWriteUtc = fi.LastWriteTimeUtc,
        };
        if (parentId != null)
            ReadAgentMeta(s, Path.Combine(fi.DirectoryName!, name + ".meta.json"));

        _states[file] = s;
    }

    /// <summary>
    /// 모든 기록 파일을 처음 보는 것처럼 다시 읽게 한다(<see cref="Reparse"/>). 기록 파일에 없는 것 — 훅이 알려 준 대기·세션 종료,
    /// 인턴 메타 — 는 옮겨 둔다. 같은 틱의 Poll 이 바로 다시 읽으므로 화면에 빈 사무실이 보이지 않는다.
    /// </summary>
    private void ResetStates()
    {
        foreach (var (file, old) in _states.ToList())
        {
            if (old.IsVirtual) continue;
            _states[file] = new TranscriptState(old.FilePath, old.Id, old.ParentId)
            {
                StartedUtc = old.StartedUtc,
                FileWriteUtc = old.FileWriteUtc,
                AgentType = old.AgentType,
                Description = old.Description,
                Wait = old.Wait,
                EndedUtc = old.EndedUtc,
            };
        }
    }

    private static void ReadAgentMeta(TranscriptState s, string metaPath)
    {
        try
        {
            if (!File.Exists(metaPath)) return;
            using var doc = JsonDocument.Parse(File.ReadAllBytes(metaPath));
            s.AgentType = ToolCatalog.Str(doc.RootElement, "agentType");
            s.Description = ToolCatalog.Str(doc.RootElement, "description");
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
        {
            // 메타가 없어도 인턴은 보여 준다
        }
    }

    // ───────────────────────── 늘어난 부분 읽기 ─────────────────────────

    private void Poll()
    {
        foreach (var s in _states.Values)
        {
            if (s.IsVirtual || string.IsNullOrWhiteSpace(s.FilePath) || s.FilePath.StartsWith("virtual:", StringComparison.OrdinalIgnoreCase)) continue;
            try
            {
                var fi = new FileInfo(s.FilePath);
                if (!fi.Exists) continue;
                s.FileWriteUtc = fi.LastWriteTimeUtc;

                long len = fi.Length;
                if (len < s.Offset)   // 파일이 통째로 다시 써짐
                {
                    s.Offset = 0;
                    s.Initialized = false;
                }
                if (len > s.Offset) ReadAppended(s, len);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // 쓰는 중이라 잠깐 못 여는 경우 — 다음 틱에 다시
            }
        }
    }

    private static void ReadAppended(TranscriptState s, long len)
    {
        long start = s.Initialized ? s.Offset : Math.Max(0, len - InitialTailBytes);
        bool skipFirstLine = !s.Initialized && start > 0;   // 중간부터 읽으면 첫 줄은 잘린 줄
        if (len - start > MaxReadBytes)
        {
            start = len - MaxReadBytes;
            skipFirstLine = true;
        }

        // 처음 읽을 때 앞부분을 건너뛰면 그 안의 최근 일주일 줄은 근무 일지(토큰 등)에만 따로 센다
        if (!s.Initialized && start > 0 && File.GetLastWriteTime(s.FilePath).Date >= DateTime.Now.Date.AddDays(-7))
        {
            try { DayStats.ScanPrefix(s, start); }
            catch (IOException) { }
        }

        int byteLen = (int)(len - start);
        var buf = ArrayPool<byte>.Shared.Rent(byteLen);
        try
        {
            using (var fs = new FileStream(s.FilePath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                fs.Seek(start, SeekOrigin.Begin);
                fs.ReadExactly(buf.AsSpan(0, byteLen));
            }

            int lastNl = Array.LastIndexOf(buf, (byte)'\n', byteLen - 1, byteLen);
            if (lastNl < 0)
            {
                // 아직 줄이 끝나지 않았다. 처음 읽는데도 이미 큰 구간(InitialTailBytes 이상)에 줄바꿈이 하나도 없으면(초대형 한 줄) 건너뛴다.
                if (!s.Initialized && (start > 0 || len >= InitialTailBytes))
                {
                    s.Offset = len;
                    s.Initialized = true;
                }
                return;
            }

            int pos = 0;
            if (skipFirstLine) pos = Array.IndexOf(buf, (byte)'\n', 0, byteLen) + 1;

            while (pos <= lastNl)
            {
                int nl = Array.IndexOf(buf, (byte)'\n', pos, lastNl - pos + 1);
                int lineLen = nl - pos;
                if (lineLen > 0 && buf[pos + lineLen - 1] == (byte)'\r') lineLen--;
                if (lineLen > 0)
                {
                    try { TranscriptParser.Apply(s, new ReadOnlyMemory<byte>(buf, pos, lineLen)); }
                    catch (Exception ex) when (ex is JsonException or InvalidOperationException) { /* 깨진 줄이나 예상과 다른 모양은 건너뛴다 */ }
                }
                pos = nl + 1;
            }

            s.Offset = start + lastNl + 1;   // 끝나지 않은 마지막 줄은 다음에 다시 읽는다
            s.Initialized = true;
        }
        finally { ArrayPool<byte>.Shared.Return(buf); }
    }

    private static IEnumerable<string> SafeDirs(string path)
    {
        try { return Directory.EnumerateDirectories(path).ToList(); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return Array.Empty<string>(); }
    }

    private static IEnumerable<FileInfo> SafeFileInfos(string path, string pattern)
    {
        try { return new DirectoryInfo(path).EnumerateFiles(pattern).ToList(); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return Array.Empty<FileInfo>(); }
    }

    private void DiscoverAntigravity(DateTime cutoff)
    {
        try
        {
            var user = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            var brainDir = Path.Combine(user, ".gemini", "antigravity", "brain");
            if (!Directory.Exists(brainDir)) return;

            // 가장 최근에 활동한 대화 기록 검색
            FileInfo? latest = null;
            foreach (var convDir in SafeDirs(brainDir))
            {
                var logPath = Path.Combine(convDir, ".system_generated", "logs", "transcript.jsonl");
                if (!File.Exists(logPath)) continue;
                var fi = new FileInfo(logPath);
                if (fi.LastWriteTimeUtc < cutoff) continue;
                if (latest == null || fi.LastWriteTimeUtc > latest.LastWriteTimeUtc)
                    latest = fi;
            }

            if (latest == null) return;
            var file = latest.FullName;

            if (!_states.TryGetValue(file, out var s))
            {
                // 기존에 출근해 있는 antigravity 직원이 있으면 그 직원에 파일 연결 (ID 일관성 유지)
                var existing = _states.Values.FirstOrDefault(x => string.Equals(x.Entrypoint, "antigravity", StringComparison.OrdinalIgnoreCase));
                if (existing != null)
                {
                    var oldKey = _states.FirstOrDefault(kv => kv.Value == existing).Key;
                    if (oldKey != null && oldKey != file) _states.Remove(oldKey);
                    existing.FilePath = file;
                    existing.FileWriteUtc = latest.LastWriteTimeUtc;
                    existing.IsVirtual = false;
                    if (existing.NoNews)   // 자리에만 앉혀 둔 시각은 버리고 기록에 적힌 시각을 쓴다
                        (existing.NoNews, existing.LastEventUtc, existing.BaseSinceUtc) = (false, default, default);
                    s = existing;
                }
                else
                {
                    var id = "mcp_" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes("virtual:mcp:antigravity:antigravity project:메인")))[..8].ToLowerInvariant();
                    s = new TranscriptState(file, id, null)
                    {
                        Entrypoint = "antigravity",
                        StartedUtc = latest.CreationTimeUtc,
                        FileWriteUtc = latest.LastWriteTimeUtc,
                        Seen = true,
                        CustomTitle = "Antigravity",
                        Cwd = "Antigravity Project",
                    };
                }
                _states[file] = s;
            }
            else
            {
                s.FileWriteUtc = latest.LastWriteTimeUtc;
            }
        }
        catch { }
    }
}
