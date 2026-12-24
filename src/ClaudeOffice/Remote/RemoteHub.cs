using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using ClaudeOffice.Hooks;
using ClaudeOffice.Monitoring;

namespace ClaudeOffice.Remote;

/// <summary>
/// 자리 비움 원격 및 바탕화면 미니펫(MiniPet): 휴대폰이나 PC 미니펫에서 보낸 지시·승인을 Claude Code 세션에 전한다.
///
/// 길은 Claude Code 훅 둘(HookSetup.InstallRemote 가 넣는다)
///   listen  : Stop·SessionStart 의 asyncRewake 훅. 뒤에서 이 프로그램에 붙어 기다리다가 지시가 오면 그 글을 돌려받고
///             종료 코드 2 로 끝난다 → Claude Code 가 쉬고 있던 세션을 깨워 그 글을 사용자 메시지로 처리한다.
///             세션마다 하나만 붙잡아 둔다(새로 오면 옛것은 빈 답으로 놓아준다).
///   approve : PermissionRequest 의 동기 훅. 자리 비움일 때(또는 미니펫이 켜져 그 세션을 보고 있을 때) 승인·거절을 기다렸다가 결정(JSON)을 돌려준다.
///             해당하지 않거나, 돌아왔거나, 오래 답이 없으면 빈 답 → 평소처럼 PC 에 승인 창이 뜬다.
/// 원격 훅을 빼면 두 훅 모두 바로 아무 일 없이 끝난다. 이 프로그램이 꺼져 있으면 approve 는 바로 끝나고(평소 승인 창),
/// listen 은 켜질 때까지 15초마다 다시 붙어 본다(세션마다 가장 새 것 하나만 — HookSetup.RemoteListenBash).
/// </summary>
internal sealed class RemoteHub
{
    /// <summary>휴대폰·미니펫 승인을 기다리는 최대 시간(훅 시간 제한 3600초 안). 지나면 PC 승인 창으로.</summary>
    public static readonly TimeSpan ApprovalHold = TimeSpan.FromMinutes(55);

    /// <summary>Claude 에게 건네는 지시 맨 앞 표시. 기록 파일에서 휴대폰·미니펫 지시를 알아보는 데도 쓴다(TranscriptParser).</summary>
    public const string TagKo = "[Claude Office 원격]", TagEn = "[Claude Office remote]";

    public const int MaxHandOff = 6000;   // 일 넘기기(PC 에서만)
    public const int MaxQueued = 5;       // 직원마다 맡아 둘 지시 수
    public const int MaxText = 1000;   // 지시·거절 이유 글자 수(데이터베이스 규칙의 암호문 크기 안)
    private const int MaxReply = Monitoring.SnapshotBuilder.ReplyMax;
    private const long LogMaxBytes = 1024 * 1024;
    private static readonly TimeSpan MsgMaxAge = TimeSpan.FromMinutes(10);   // 이보다 오래된(또는 시계가 이만큼 앞선) 지시는 버린다

    private static readonly JsonSerializerOptions JsonOptions = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    private readonly object _lock = new();
    private readonly object _logLock = new();
    private readonly string? _logPath;
    private readonly string? _heldPath;
    private readonly Dictionary<string, Listener> _listeners = new(StringComparer.Ordinal);    // 세션 → 기다리는 listen 훅
    private readonly Dictionary<string, Approval> _approvals = new(StringComparer.Ordinal);    // 요청 번호 → 답을 기다리는 승인
    private readonly Dictionary<string, List<QueuedMsg>> _queued = new(StringComparer.Ordinal); // 세션 → 아직 못 건넨 지시(세션이 다시 붙으면 바로)
    private readonly Dictionary<string, Said> _said = new(StringComparer.Ordinal);             // 세션 → 마지막 지시와 그 처리 상태
    private readonly Dictionary<string, Said> _replies = new(StringComparer.Ordinal);          // 세션 → Claude 의 마지막 답(Stop 훅이 알려 줌)
    private readonly Dictionary<string, DateTime> _nonces = new(StringComparer.Ordinal);       // 이미 처리한 휴대폰 메시지(같은 것을 두 번 받지 않게)
    private readonly Dictionary<string, string> _mcpProviders = new(StringComparer.OrdinalIgnoreCase); // 가상 세션 ID -> AI 제공자 (antigravity, claude-desktop 등)
    private bool _away;
    private DateTime _awaySinceUtc;
    private bool _pcIdle;      // PC 를 아무도 안 쓰는 중(입력 없음·화면 잠금) — 이때만 휴대폰이 자리 비움을 켤 수 있다
    private int _autoMinutes;  // 입력이 없으면 몇 분 뒤 저절로 자리 비움(0 = 끔) — 휴대폰 안내 글용
    private bool _petOpen;     // 바탕화면 미니펫이 켜져 있는지(켜져 있으면 자리 비움이 아니어도 대표 세션의 승인을 미니펫에서 처리 가능)
    private string? _petSid;   // 미니펫 대표 세션 ID(비어 있으면 자동 선택 — 어느 세션이든 승인 대기 가능)

    public RemoteHub(string? logPath)
    {
        _logPath = logPath;
        _heldPath = logPath is null ? null : Path.Combine(Path.GetDirectoryName(logPath)!, "held.json");
        RestoreRecentPcQueues();
        RestoreHeld();
    }

    /// <summary>원격 상태가 바뀔 때마다(아무 스레드에서나).</summary>
    public event Action? Changed;

    /// <summary>휴대폰에서 세션 긴급 작업 중단(Ctrl+C)을 요청했을 때 발생한다.</summary>
    public event Action<string>? StopRequested;

    /// <summary>외부 AI(MCP) 세션으로 사용자 지시가 도착했을 때(모바일 원격 포함) 발생한다.</summary>
    public event Action<string, string>? InstructionReceivedForExternalAi;

    /// <summary>원격 훅이 Claude Code 설정에 들어 있는지 — 없으면 원격은 꺼진 것.</summary>
    public static bool Installed => InstalledForTest ?? HookSetup.IsRemoteInstalled();

    /// <summary>단위 시험용 — 이 PC 의 실제 Claude Code 설정에 훅이 있는지와 상관없이 정한다(null 이면 실제 설정을 본다).</summary>
    internal static bool? InstalledForTest { get; set; }

    public bool Away { get { lock (_lock) return _away; } }

    /// <param name="Alive">이 훅을 띄운 Claude 가 살아 있는지(모르면 null = 살아 있다고 본다)</param>
    private sealed record Listener(string Sid, TaskCompletionSource<string?> Tcs, DateTime SinceUtc, Func<bool>? Alive);

    private sealed record Approval(string Id, string Sid, string Kind, string Text, string? Detail, string[]? Options, string? Diff, DateTime SinceUtc, TaskCompletionSource<string?> Tcs);

    private sealed record QueuedMsg(string Text, bool FromPc) { public DateTime Utc { get; init; } = DateTime.UtcNow; }

    private sealed record Said(string Text, DateTime Utc, string State);   // State: queued | delivered | dropped

    // ───────────────────────── 훅 쪽 ─────────────────────────

    /// <summary>훅 수신기가 /remote/&lt;kind&gt; 요청을 넘긴다. 돌려준 바이트가 응답 본문(빈 것이면 "할 일 없음"). gone: 훅 쪽 연결이 끊김.</summary>
    public Task<byte[]> HandleAsync(string kind, byte[] body, CancellationToken gone, Func<bool>? alive = null) => kind switch
    {
        "listen" => ListenAsync(body, alive, gone),
        "approve" => ApproveAsync(body, gone),
        "pretool" => PreToolAsync(body),
        _ => Task.FromResult(Array.Empty<byte>()),
    };

    private static readonly TimeSpan SettleGrace = TimeSpan.FromSeconds(3);

    /// <summary>
    /// 도구 실행 전 알림(async 훅 — Claude 는 이 답을 기다리지 않는다). 터미널에서 이미 답한 질문·승인을 정리만 한다.
    /// 긴급 중단은 이 알림이 아니라 중단 표시 파일을 보는 훅이 막는다(RequestStop).
    /// </summary>
    private Task<byte[]> PreToolAsync(byte[] body)
    {
        if (!Installed || ParseHook(body) is not { } h) return Task.FromResult(Array.Empty<byte>());
        List<Approval> toClear = [];
        // 기다리지 않는 훅이라 이 알림이 바로 뒤의 승인 요청(PermissionRequest)보다 늦게 올 수 있다 — 방금 생긴 것은 그 도구 자신의 질문·승인일 수 있으니 남긴다
        var before = DateTime.UtcNow - SettleGrace;
        lock (_lock)
        {
            // 새 도구가 실행되려 함: 이전 질문이나 완료된 다른 도구 승인은 터미널에서 이미 처리되었음
            foreach (var (id, a) in _approvals.Where(kv => kv.Value.Sid == h.Sid && kv.Value.SinceUtc < before && (kv.Value.Kind == "question" || kv.Value.Text != (h.ToolText ?? h.Tool))).ToList())
            {
                _approvals.Remove(id);
                toClear.Add(a);
            }
        }
        foreach (var a in toClear) a.Tcs.TrySetResult(null);
        if (toClear.Count > 0) Notify();
        return Task.FromResult(Array.Empty<byte>());
    }

    /// <summary>
    /// 긴급 중단 표시 파일(세션마다)을 남긴다 — 다음 도구 실행 전에 중단 확인 훅이 보고, 안내를 Claude 에게 넘긴 뒤 지운다(한 번만).
    /// 이 프로그램에 묻지 않는 훅이라 프로그램이 꺼져 있어도 Claude 가 기다리지 않는다.
    /// </summary>
    private static void SetStopFlag(string sid, string message)
    {
        if (HookSetup.StopFlagPath(sid) is not { } path) return;
        try
        {
            Directory.CreateDirectory(HookSetup.StopFlagDir);
            File.WriteAllText(path, message, new UTF8Encoding(false));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    // 쓰이지 않은 중단 표시를 언제까지 둘지. 일하던 직원은 길게 생각하다 도구를 쓸 수 있어 넉넉히 둔다.
    internal static readonly TimeSpan StopKeep = TimeSpan.FromMinutes(10), StopKeepIdle = TimeSpan.FromSeconds(30);
    private readonly Dictionary<string, DateTime> _stopUntil = [];

    /// <summary>때가 지난 중단 표시를 지운다(앱의 15초 시계가 부른다).</summary>
    public void SweepStopFlags(DateTime nowUtc)
    {
        List<string> old;
        lock (_lock)
        {
            old = _stopUntil.Where(kv => kv.Value <= nowUtc).Select(kv => kv.Key).ToList();
            foreach (var sid in old) _stopUntil.Remove(sid);
        }
        foreach (var sid in old) ClearStopFlag(sid);
    }

    /// <summary>이 세션이 지금 지시를 바로 받을 수 있는지(대기 훅이 붙어 있고 그 Claude 가 살아 있음).</summary>
    public bool IsListening(string sid) { lock (_lock) { DropIfDead(sid); return _listeners.ContainsKey(sid); } }

    private readonly HashSet<string> _closed = new(StringComparer.Ordinal);   // Claude 가 알리지 않고 끝난 세션(다시 열어 훅이 붙으면 뺀다)

    /// <summary>Claude 가 끝난 것을 확인한 세션인지(SessionEnd 를 보내지 못하고 강제로 끝난 것).</summary>
    public bool IsClosed(string sid) { lock (_lock) return _closed.Contains(sid); }

    /// <summary>
    /// 대기 훅만 남고 Claude 는 끝났으면 연결에서 뺀다 — 거기 건네면 아무도 못 받는다. _lock 안에서 부른다.
    /// 훅에는 답하지 않고 붙잡아 둔다: 빈 답이면 3초마다 다시 붙고, 글을 주면 혹시 잘못 봤을 때 Claude 가 깨어난다.
    /// </summary>
    private bool DropIfDead(string sid)
    {
        if (!_listeners.TryGetValue(sid, out var l) || l.Alive is null || l.Alive()) return false;
        _listeners.Remove(sid);
        _closed.Add(sid);
        Log("listen-dead", sid, "-");
        return true;
    }

    /// <summary>끝난 Claude 의 대기 훅을 연결에서 뺀다(앱의 15초 시계가 부른다).</summary>
    public void SweepListeners()
    {
        bool changed = false;
        lock (_lock)
            foreach (var sid in _listeners.Keys.ToList()) changed |= DropIfDead(sid);
        if (changed) Notify();
    }

    private static void ClearStopFlag(string sid)
    {
        if (HookSetup.StopFlagPath(sid) is not { } path) return;
        try { File.Delete(path); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    /// <summary>남아 있는 중단 표시를 모두 지운다(앱을 켤 때·끌 때 — 꺼진 사이 남은 표시가 다음 대화의 첫 도구를 막지 않게).</summary>
    public static void ClearAllStopFlags()
    {
        try
        {
            if (!Directory.Exists(HookSetup.StopFlagDir)) return;
            foreach (var f in Directory.GetFiles(HookSetup.StopFlagDir)) File.Delete(f);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    private async Task<byte[]> ListenAsync(byte[] body, Func<bool>? alive, CancellationToken gone)
    {
        if (!Installed || ParseHook(body) is not { } h) return [];
        if (alive != null && !alive())
        {
            // 이 프로그램을 껐다 켠 뒤 다시 붙은, 이미 끝난 Claude 의 훅 — 맡아 둔 지시를 가져가지 않게 붙잡아만 둔다(DropIfDead 와 같은 이유)
            lock (_lock)
            {
                if (!_listeners.ContainsKey(h.Sid)) _closed.Add(h.Sid);
                Log("listen-dead", h.Sid, "-");
            }
            try { await Task.Delay(Timeout.Infinite, gone); } catch (OperationCanceledException) { }
            return [];
        }
        Listener me;
        string? now = null;
        List<Approval> toClear = [];
        ClearStopFlag(h.Sid);   // 답을 마쳤으니(Stop·SessionStart) 쓰이지 않은 중단 표시가 다음 대화를 막지 않게
        lock (_lock)
        {
            if (h.Event == "Stop" && !string.IsNullOrWhiteSpace(h.LastMessage))
                _replies[h.Sid] = new Said(ToolCatalog.ClipMultiline(h.LastMessage.Trim(), MaxReply), DateTime.UtcNow, "reply");

            // 세션이 응답을 마쳤으므로(Stop), 대기 중이던 질문/승인은 터미널에서 이미 처리되었음
            foreach (var (id, a) in _approvals.Where(kv => kv.Value.Sid == h.Sid).ToList())
            {
                _approvals.Remove(id);
                toClear.Add(a);
            }

            // 이 세션에 못 건넨 지시가 있으면 기다리지 않고 바로 — 일하는 중에 보낸 것은 일을 마치는 순간 이어서 받는다
            if (_queued.Remove(h.Sid, out var waiting) && waiting.Count > 0)
            {
                now = string.Join("\n\n", waiting.Select(x => x.Text));
                _said[h.Sid] = new Said(now, DateTime.UtcNow, "delivered");
                Log("deliver", h.Sid, now);
            }

            me = new Listener(h.Sid, new TaskCompletionSource<string?>(TaskCreationOptions.RunContinuationsAsynchronously), DateTime.UtcNow, alive);
            _closed.Remove(h.Sid);
            if (_listeners.Remove(h.Sid, out var old)) old.Tcs.TrySetResult(null);   // 같은 세션의 옛 훅은 놓아준다
            if (now is null) _listeners[h.Sid] = me;
        }
        foreach (var a in toClear) a.Tcs.TrySetResult(null);
        Notify();
        if (now != null) return Encoding.UTF8.GetBytes(Instruction(now));

        string? result;
        try { result = await me.Tcs.Task.WaitAsync(gone); }
        catch (OperationCanceledException) { result = null; }

        bool changed = false;
        lock (_lock)
        {
            if (_listeners.TryGetValue(h.Sid, out var cur) && cur == me) { _listeners.Remove(h.Sid); changed = true; }
        }
        if (changed) Notify();
        return result is null ? [] : Encoding.UTF8.GetBytes(result);
    }

    private async Task<byte[]> ApproveAsync(byte[] body, CancellationToken gone)
    {
        if (!Installed || ParseHook(body) is not { } h || h.Tool is null) return [];
        Approval me;
        lock (_lock)
        {
            if (!_away && !_petOpen) return [];
            var id = Convert.ToHexString(RandomNumberGenerator.GetBytes(5)).ToLowerInvariant();
            var kind = h.Tool == "AskUserQuestion" ? "question" : "tool";
            me = new Approval(id, h.Sid, kind, h.ToolText ?? h.Tool, h.Detail, h.Options, h.Diff, DateTime.UtcNow,
                new TaskCompletionSource<string?>(TaskCreationOptions.RunContinuationsAsynchronously));
            _approvals[id] = me;
            Log(kind == "question" ? "question" : "ask", h.Sid, me.Detail ?? me.Text);
        }
        Notify();

        string? decision;
        try { decision = await me.Tcs.Task.WaitAsync(ApprovalHold, gone); }
        catch (Exception ex) when (ex is OperationCanceledException or TimeoutException) { decision = null; }

        lock (_lock) _approvals.Remove(me.Id);
        Notify();
        return decision is null ? [] : Encoding.ASCII.GetBytes(decision);
    }


    /// <summary>
    /// 세션들의 최신 대화 기록 상태(TranscriptWatcher)를 대조하여,
    /// 터미널이나 VS Code 등에서 이미 답변/처리되어 완료된 질문(AskUserQuestion) 및 승인 대기 항목을 즉시 제거한다.
    /// </summary>
    public void SettleApprovals(IEnumerable<Monitoring.TranscriptState> states)
    {
        List<Approval> toClear = [];
        lock (_lock)
        {
            if (_approvals.Count == 0) return;
            var list = states.ToList();

            foreach (var (id, a) in _approvals.ToList())
            {
                var s = list.FirstOrDefault(x => string.Equals(x.Id, a.Sid, StringComparison.OrdinalIgnoreCase)
                                              || string.Equals(x.ParentId, a.Sid, StringComparison.OrdinalIgnoreCase));
                if (s == null) continue;

                // 1) 질문(AskUserQuestion) 대기 항목인데, transcript 상에서 결과(tool_result)를 받았거나 Pending 목록에서 사라진 경우
                bool isQuestion = a.Kind == "question" || a.Text.Contains("질문");
                bool toolResolved = s.ResolvedUtc.TryGetValue("AskUserQuestion", out var resUtc) && resUtc >= a.SinceUtc;
                bool notInPending = !s.Pending.Values.Any(p => p.Name == "AskUserQuestion" || (a.Kind != "question" && p.Name == a.Text));
                bool hasNewerActivity = s.LastActivityUtc > a.SinceUtc + TimeSpan.FromSeconds(1);
                bool notWaiting = s.Wait == null && notInPending;

                // 세션이 thinking, reading, writing, running, talking, idle 등 이미 다음 단계 작업을 수행 중이면 이미 질문에 답한 것임
                if (toolResolved || (hasNewerActivity && notWaiting) || (s.Wait == null && notInPending && (DateTime.UtcNow - a.SinceUtc > TimeSpan.FromSeconds(3))))
                {
                    _approvals.Remove(id);
                    toClear.Add(a);
                    Log("settle-ask", a.Sid, $"Auto-cleared completed {a.Kind} (id={id}, text={a.Text})");
                }
            }
        }

        if (toClear.Count > 0)
        {
            foreach (var a in toClear)
            {
                a.Tcs.TrySetResult(null);
            }
            Notify();
        }
    }
    // ───────────────────────── 휴대폰·PC 미니펫·본창 상세 패널 쪽 ─────────────────────────

    /// <summary>바탕화면 미니펫 표시 여부와 대표 세션 ID 를 갱신한다. 미니펫이 켜져 있으면 모든 세션의 승인·질문을 미니펫/본창에서 처리할 수 있고, 미니펫을 끄면(자리 비움이 아닐 때) 대기 중이던 요청을 터미널로 돌려준다.</summary>
    public void SetPet(bool open, string? sid)
    {
        bool changed = false;
        lock (_lock)
        {
            var norm = string.IsNullOrWhiteSpace(sid) ? null : sid.Trim();
            if (_petOpen == open && _petSid == norm) return;
            _petOpen = open;
            _petSid = norm;
            changed = true;
            if (!_away && !_petOpen)
            {
                foreach (var (id, a) in _approvals.ToList())
                {
                    _approvals.Remove(id);
                    a.Tcs.TrySetResult(null);
                }
            }
        }
        if (changed) Notify();
    }

    /// <summary>가상 세션 ID(mcp_*)와 AI 제공자(antigravity, deepseek, claude-desktop 등)의 매핑을 등록한다.</summary>
    public void RegisterMcpSession(string sid, string? aiProvider, string? projectName = null, string? sessionName = null)
    {
        if (string.IsNullOrWhiteSpace(sid)) return;
        lock (_lock)
        {
            if (!string.IsNullOrWhiteSpace(aiProvider))
            {
                _mcpProviders[sid] = aiProvider.Trim().ToLowerInvariant();
            }
        }
    }

    /// <summary>세션 ID 또는 프로젝트명/세션명/AI 제공자에 대해 대기 중인 지시를 꺼내 간다 (Claude 데스크톱 MCP 도구 반환값용).</summary>
    public string? PopPendingInstruction(string sid, string? projectName = null, string? sessionName = null, string? aiProvider = null)
    {
        string? deliveredText = null;
        lock (_lock)
        {
            if (!string.IsNullOrWhiteSpace(aiProvider))
            {
                _mcpProviders[sid] = aiProvider.Trim().ToLowerInvariant();
            }

            if (_queued.TryGetValue(sid, out var list) && list.Count > 0)
            {
                deliveredText = string.Join("\n", list.Select(x => x.Text));
                _queued.Remove(sid);
                _said[sid] = new Said(deliveredText, DateTime.UtcNow, "delivered");
                Log("mcp-deliver", sid, deliveredText);
            }
            else
            {
                foreach (var kvp in _queued)
                {
                    var qSid = kvp.Key;
                    bool match = (sessionName != null && qSid.Contains(sessionName, StringComparison.OrdinalIgnoreCase))
                              || (projectName != null && qSid.Contains(projectName, StringComparison.OrdinalIgnoreCase));
                    if (match && kvp.Value.Count > 0)
                    {
                        deliveredText = string.Join("\n", kvp.Value.Select(x => x.Text));
                        _queued.Remove(qSid);
                        _said[qSid] = new Said(deliveredText, DateTime.UtcNow, "delivered");
                        Log("mcp-deliver", qSid, deliveredText);
                        break;
                    }
                }

                // 폴백: 가상 세션(mcp_*)용 대기 지시 중 AI 제공자가 일치하는 것만 안전하게 전달
                // (Antigravity/DeepSeek용 지시를 Claude Desktop이 가로채지 못하도록 원천 차단)
                if (deliveredText == null)
                {
                    var mcpQueued = _queued.Where(kv => kv.Key.StartsWith("mcp_") && kv.Value.Count > 0).ToList();
                    if (mcpQueued.Count > 0)
                    {
                        var reqAi = aiProvider?.Trim().ToLowerInvariant();
                        foreach (var kvp in mcpQueued)
                        {
                            _mcpProviders.TryGetValue(kvp.Key, out var targetAi);
                            targetAi = targetAi?.Trim().ToLowerInvariant();

                            if (!string.IsNullOrEmpty(reqAi) && !string.IsNullOrEmpty(targetAi) && reqAi != targetAi)
                            {
                                continue;
                            }

                            deliveredText = string.Join("\n", kvp.Value.Select(x => x.Text));
                            _queued.Remove(kvp.Key);
                            _said[kvp.Key] = new Said(deliveredText, DateTime.UtcNow, "delivered");
                            Log("mcp-deliver", kvp.Key, deliveredText);
                            break;
                        }
                    }
                }
            }
        }
        if (deliveredText != null) Notify();
        return deliveredText;
    }

    /// <summary>외부 AI 창으로 GUI 붙여넣기 전달이 완료되었을 때 대기열을 비워 MCP 중복 전달을 방지한다.</summary>
    public void MarkDeliveredFromWindow(string sid, string text)
    {
        if (string.IsNullOrWhiteSpace(sid)) return;
        bool changed = false;
        lock (_lock)
        {
            if (_queued.Remove(sid)) changed = true;
            _said[sid] = new Said(text.Trim(), DateTime.UtcNow, "delivered");
            Log("window-deliver", sid, text);
            changed = true;
        }
        if (changed) Notify();
    }

    /// <summary>외부 AI(MCP) 세션이 상태/응답을 보고했을 때 마지막 답(_replies)을 갱신한다.</summary>
    public void OnMcpReply(string sid, string? text)
    {
        if (string.IsNullOrWhiteSpace(sid) || string.IsNullOrWhiteSpace(text)) return;
        var clean = text.Trim();
        lock (_lock)
        {
            _replies[sid] = new Said(clean, DateTime.UtcNow, "reply");
        }
        Notify();
    }

    /// <summary>아직 세션에 전달되지 않고 대기열(_queued)에 있는 지시를 취소한다.</summary>
    public void CancelQueued(string sid)
    {
        if (string.IsNullOrEmpty(sid)) return;
        bool changed = false;
        lock (_lock)
        {
            if (_queued.Remove(sid)) changed = true;
            if (_said.TryGetValue(sid, out var s) && s.State == "queued")
            {
                _said.Remove(sid);
                changed = true;
            }
            if (changed) Log("cancel-queue", sid, "-");
        }
        if (changed) Notify();
    }

    /// <summary>세션에 긴급 중단이 요청됨(휴대폰 🛑 또는 PC 🛑). 대기열을 비우고, 승인 대기 중이면 거절하며, 다음 도구 실행을 막는 표시 파일을 남긴다.</summary>
    /// <param name="idle">쉬는 직원에게 누름 — 막을 도구가 없으니 표시를 짧게만 둔다(다음 대화의 첫 도구를 막지 않게).</param>
    public void RequestStop(string sid, bool idle = false)
    {
        if (string.IsNullOrEmpty(sid)) return;
        lock (_lock) _stopUntil[sid] = DateTime.UtcNow + (idle ? StopKeepIdle : StopKeep);
        SetStopFlag(sid, L.T("🛑 사용자가 모바일/미니위젯에서 긴급 작업 중단을 요청했습니다. 작업을 즉시 중단하고 대기하세요.",
                             "🛑 The user requested an emergency stop from mobile/MiniWidget. Halt the task immediately and wait."));
        bool changed = false;
        lock (_lock)
        {
            if (_queued.Remove(sid)) changed = true;
            if (_said.TryGetValue(sid, out var s) && s.State == "queued")
            {
                _said.Remove(sid);
                changed = true;
            }
            foreach (var (id, a) in _approvals.Where(kv => kv.Value.Sid == sid).ToList())
            {
                _approvals.Remove(id);
                a.Tcs.TrySetResult(DenyJson(followUp: false));
                changed = true;
            }
            Log("stop-req", sid, "-");
        }
        if (changed) Notify();
    }

    /// <summary>PC 바탕화면 미니펫에서 보낸 지시 — 사용자가 직접 PC 에서 입력한 것이므로 자리 비움 여부와 상관없이 바로 전달·대기열에 넣는다. 맡아 둔 것이 꽉 차 못 맡았으면 false.</summary>
    public bool SayFromPc(string sid, string text, int max = MaxText, string? aiProvider = null)
    {
        if (!string.IsNullOrWhiteSpace(aiProvider))
        {
            lock (_lock) { _mcpProviders[sid] = aiProvider.Trim().ToLowerInvariant(); }
        }
        text = text.Trim();
        if (string.IsNullOrEmpty(sid) || string.IsNullOrEmpty(text)) return true;
        if (text.Length > max) text = text[..max];
        lock (_lock)
        {
            DropIfDead(sid);
            if (_listeners.Remove(sid, out var l))
            {
                l.Tcs.TrySetResult(Instruction(text));
                _said[sid] = new Said(text, DateTime.UtcNow, "delivered");
                Log("pc-deliver", sid, text);
            }
            else
            {
                if (!_queued.TryGetValue(sid, out var list)) _queued[sid] = list = [];
                if (list.Count >= MaxQueued) { Log("pc-full", sid, text); return false; }
                list.Add(new QueuedMsg(text, FromPc: true));
                _said[sid] = new Said(string.Join("\n\n", list.Select(x => x.Text)), DateTime.UtcNow, "queued");
                Log("pc-queue", sid, text);
            }
        }
        Notify();
        return true;
    }

    /// <summary>여러 직원에게 보낼 때의 대상: 화면이 고른(sids) 직원 중 지금 출근한 직원. 고른 목록이 없으면 아무에게도 보내지 않는다.</summary>
    public static List<(string Sid, string? Entry)> BroadcastTargets(JsonElement msg, string? snapshot)
    {
        var to = new List<(string, string?)>();
        if (snapshot is null || !msg.TryGetProperty("sids", out var ids) || ids.ValueKind != JsonValueKind.Array) return to;
        var picked = ids.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToHashSet(StringComparer.Ordinal);
        try
        {
            using var doc = JsonDocument.Parse(snapshot);
            foreach (var s in doc.RootElement.GetProperty("sessions").EnumerateArray())
            {
                var sid = s.GetProperty("id").GetString();
                if (sid is null || !picked.Remove(sid) || s.GetProperty("act").GetString() == "away") continue;
                to.Add((sid, s.TryGetProperty("entry", out var e) ? e.GetString() : null));
            }
        }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException) { }
        return to;
    }

    /// <summary>PC 미니펫에서 승인(true)·거절(false)·터미널로 넘기기(null)를 눌렀을 때.</summary>
    public void DecideFromPc(string id, bool? allow, string? text)
    {
        if (allow is null)
        {
            lock (_lock)
            {
                if (!_approvals.Remove(id, out var a)) return;
                a.Tcs.TrySetResult(null);
                Log("pc-pass", a.Sid, a.Detail ?? a.Text);
            }
            Notify();
            return;
        }
        DecideCore(id, allow.Value, text, fromPc: true);
    }

    /// <summary>휴대폰이 보낸 것(해독해 둔 것)을 처리한다. 올리기 스레드에서 불린다.</summary>
    public void FromPhone(IEnumerable<RemoteMsg> msgs)
    {
        foreach (var m in msgs)
        {
            if (!Fresh(m)) continue;
            switch (m.Kind)
            {
                case "say" when m.Sid != null && !string.IsNullOrWhiteSpace(m.Text): Say(m.Sid, m.Text); break;
                case "cancel" when m.Sid != null: CancelQueued(m.Sid); break;
                case "stop" when m.Sid != null:
                    RequestStop(m.Sid);
                    StopRequested?.Invoke(m.Sid);
                    Log("stop-phone", m.Sid, "-");
                    break;
                case "ok" when m.Req != null: DecideCore(m.Req, allow: true, m.Text, fromPc: false); break;
                case "no" when m.Req != null: DecideCore(m.Req, allow: false, m.Text, fromPc: false); break;
                case "away": AwayFromPhone(); break;
                case "sched" when m.Sid != null && m.Req != null && !string.IsNullOrWhiteSpace(m.Text): ScheduleFromPhone(m.Sid, m.Text, m.At, m.Req); break;
                case "unsched" when m.Req != null:
                    if (Schedule?.Remove(m.Req) != true) break;
                    Log("unsched-phone", "-", m.Req);
                    ScheduleChanged?.Invoke();
                    Notify();
                    break;
            }
        }
    }

    // ───────────────────────── ⏰ 휴대폰에서 건 예약 ─────────────────────────

    /// <summary>예약 목록(PC 화면과 함께 쓴다). 휴대폰이 볼 수 있게 상태에 함께 싣는다.</summary>
    public SaySchedule? Schedule { get; set; }

    /// <summary>휴대폰이 예약을 넣거나 뺐다. 올리기 스레드에서 불린다.</summary>
    public event Action? ScheduleChanged;

    private readonly List<(string Id, bool Ok)> _schedAcks = [];   // 휴대폰이 보낸 예약을 받았는지(최근 20건) — 이미 보내져 목록에 없는 것도 받은 줄 알게

    private void ScheduleFromPhone(string sid, string text, long at, string id)
    {
        bool allowed;
        // 지시와 같은 조건: 누가 PC 를 쓰는 동안에는 휴대폰에서 끼어들지 않는다. 예약만으로 자리 비움을 켜지는 않는다
        lock (_lock) allowed = _away || _pcIdle || sid.StartsWith("mcp_", StringComparison.OrdinalIgnoreCase);
        // SaySchedule 은 자기 잠금 안에서 이 허브에 묻기도 하므로(TakeDue) _lock 밖에서 부른다
        bool ok = allowed && Schedule?.Add(sid, text, at, DateTimeOffset.UtcNow, id) == true;
        lock (_lock)
        {
            _schedAcks.Add((id, ok));
            if (_schedAcks.Count > 20) _schedAcks.RemoveAt(0);
        }
        Log(ok ? "sched-phone" : "sched-refused", sid, text);
        if (ok) ScheduleChanged?.Invoke();
        Notify();
    }

    /// <summary>
    /// PC 가 알려 주는 자리 상태(MainWindow 가 몇 초마다): idle = 아무도 안 쓰는 중(입력 없음·화면 잠금), autoMinutes = 저절로 자리 비움까지.
    /// 휴대폰은 PC 가 idle 일 때만 자리 비움을 켤 수 있다 — 누가 PC 를 쓰는 동안에는 휴대폰 지시가 끼어들지 않게.
    /// </summary>
    public void SetPresence(bool idle, int autoMinutes)
    {
        lock (_lock)
        {
            if (_pcIdle == idle && _autoMinutes == autoMinutes) return;
            _pcIdle = idle;
            _autoMinutes = autoMinutes;
        }
        Notify();
    }

    /// <summary>휴대폰이 화면을 보고 있다며 자리 비움을 부탁함(휴대폰 화면이 열려 있고 PC 가 비어 있을 때 저절로 보냄) — PC 를 아무도 안 쓰고 있을 때만.</summary>
    private void AwayFromPhone()
    {
        lock (_lock)
        {
            if (_away) return;
            if (!_pcIdle) { Log("away-refused", "-", "phone (PC in use)"); return; }
            TurnAwayOn("phone");
        }
        Notify();
    }

    private void TurnAwayOn(string why)   // _lock 안에서
    {
        _away = true;
        _awaySinceUtc = DateTime.UtcNow;
        Log("away-on", "-", why);
    }

    /// <summary>오래됐거나 이미 받은 메시지는 버린다(휴대폰 시계가 조금 틀려도 되게 앞뒤 10분).</summary>
    private bool Fresh(RemoteMsg m)
    {
        var now = DateTime.UtcNow;
        var t = DateTimeOffset.FromUnixTimeMilliseconds(Math.Clamp(m.T, 0, 253402300799999)).UtcDateTime;
        if (string.IsNullOrEmpty(m.N) || (now - t).Duration() > MsgMaxAge) return false;
        lock (_lock)
        {
            foreach (var old in _nonces.Where(kv => now - kv.Value > MsgMaxAge * 3).Select(kv => kv.Key).ToList()) _nonces.Remove(old);
            return _nonces.TryAdd(m.N, now);
        }
    }

    private void Say(string sid, string text, int max = MaxText)
    {
        text = text.Trim();
        if (text.Length > max) text = text[..max];
        string? triggerExternalSid = null;
        string? triggerExternalText = null;
        lock (_lock)
        {
            bool isExternal = sid.StartsWith("mcp_", StringComparison.OrdinalIgnoreCase);

            DropIfDead(sid);

            // 자리 비움이 아니어도 PC 를 아무도 안 쓰고 있거나 외부 AI 세션이면 보내는 순간 켠다
            if (!_away && _pcIdle) TurnAwayOn("phone-say");

            if (!_away && !isExternal)
            {
                _said[sid] = new Said(text, DateTime.UtcNow, "dropped");
                Log("drop", sid, text);
            }
            else if (_listeners.Remove(sid, out var l))
            {
                l.Tcs.TrySetResult(Instruction(text));
                _said[sid] = new Said(text, DateTime.UtcNow, "delivered");
                Log("deliver", sid, text);
            }
            else
            {
                // 지금 일하는 중이거나 아직 훅이 붙지 않은 세션 — 일을 마치고 다시 붙는 순간 건넨다
                if (!_queued.TryGetValue(sid, out var list)) _queued[sid] = list = [];
                if (list.Count < MaxQueued) list.Add(new QueuedMsg(text, FromPc: false));
                _said[sid] = new Said(string.Join("\n\n", list.Select(x => x.Text)), DateTime.UtcNow, isExternal ? "delivered" : "queued");
                Log("queue", sid, text);

                if (isExternal)
                {
                    triggerExternalSid = sid;
                    triggerExternalText = text;
                }
            }
        }
        if (triggerExternalSid != null && triggerExternalText != null)
        {
            try
            {
                InstructionReceivedForExternalAi?.Invoke(triggerExternalSid, triggerExternalText);
            }
            catch { }
        }

        try
        {
            Notify();
        }
        catch { }
    }

    /// <summary>
    /// 승인·거절·질문 응답. 거절하며 "대신 할 일"을 썼거나 객관식 질문(AskUserQuestion)에 답을 골랐으면
    /// 그 글은 도구 결과에 싣지 않고 지시와 같은 길(listen 깨우기 훅)로 따로 보낸다 —
    /// Claude 는 도구 결과 속 지시를 사용자의 말로 믿지 않는다(프롬프트 주입 방어). 깨우는 훅의 글은 사용자 메시지로 받는다.
    /// </summary>
    private void DecideCore(string id, bool allow, string? text, bool fromPc)
    {
        string? follow = null, sid;
        lock (_lock)
        {
            if (!_approvals.Remove(id, out var a)) return;   // 이미 끝났거나 PC 에서 처리함
            text = string.IsNullOrWhiteSpace(text) ? null : text.Trim() is { Length: > MaxText } t ? t[..MaxText] : text.Trim();
            sid = a.Sid;
            if (a.Kind == "question" && allow && text != null)
            {
                a.Tcs.TrySetResult(QuestionAnswerJson());
                Log("answer", a.Sid, (a.Detail ?? a.Text) + " → " + text);
                var q = ToolCatalog.Clip(a.Detail ?? a.Text, 200);
                follow = L.T($"방금 질문({q})에 대한 답입니다:\n{text}",
                             $"Here is my answer to your question ({q}):\n{text}");
            }
            else
            {
                a.Tcs.TrySetResult(allow ? AllowJson() : DenyJson(followUp: text != null));
                Log(allow ? "allow" : "deny", a.Sid, (a.Detail ?? a.Text) + (text != null ? " — " + text : ""));
                if (!allow && text != null)
                {
                    var what = ToolCatalog.Clip(a.Detail ?? a.Text, 200);
                    follow = L.T($"방금 거절한 요청({what}) 대신 이렇게 해 주세요:\n{text}",
                                 $"Instead of the request I just denied ({what}), do this:\n{text}");
                }
            }
        }
        Notify();
        if (follow != null)
        {
            if (fromPc) SayFromPc(sid, follow, MaxText + 300);
            else Say(sid, follow, MaxText + 300);
        }
    }

    /// <summary>
    /// 자리 비움 켜기·끄기(PC 쪽: 화면 잠금·입력 없음·돌아옴, 원격 해제). 휴대폰은 AwayFromPhone·Say 로 PC 가 비어 있을 때만 켠다.
    /// 끄면 휴대폰을 기다리던 승인은 모두 PC 승인 창으로(단 미니펫이 켜져 있으면 유지), 못 건넨 지시는 버린다.
    /// </summary>
    public void SetAway(bool on, string why)
    {
        lock (_lock)
        {
            if (_away == on) return;
            if (on) TurnAwayOn(why);
            else
            {
                _away = false;
                _awaySinceUtc = default;
                if (!_petOpen)
                {
                    foreach (var (id, a) in _approvals.ToList())
                    {
                        _approvals.Remove(id);
                        a.Tcs.TrySetResult(null);
                    }
                }
                if (why == "hooks-off")
                {
                    foreach (var (sid, list) in _queued)
                        _said[sid] = new Said(string.Join("\n\n", list.Select(x => x.Text)), DateTime.UtcNow, "dropped");
                    _queued.Clear();
                }
                else
                {
                    // PC로 돌아왔을 때(back·unlock)는 휴대폰에서 보낸 대기열만 취소하고, PC(미니펫·본창)에서 직접 보낸 대기 지시는 그대로 유지한다
                    foreach (var (sid, list) in _queued.ToList())
                    {
                        if (sid.StartsWith("mcp_", StringComparison.OrdinalIgnoreCase)) continue; // 외부 AI 지시는 PC 복귀로 자동 취소하지 않음
                        var dropped = list.Where(x => !x.FromPc).ToList();
                        list.RemoveAll(x => !x.FromPc);
                        if (list.Count == 0)
                        {
                            _queued.Remove(sid);
                            if (dropped.Count > 0)
                                _said[sid] = new Said(string.Join("\n\n", dropped.Select(x => x.Text)), DateTime.UtcNow, "dropped");
                        }
                        else if (dropped.Count > 0)
                        {
                            _said[sid] = new Said(string.Join("\n\n", list.Select(x => x.Text)), DateTime.UtcNow, "queued");
                        }
                    }
                }
                Log("away-off", "-", why);
            }
        }
        Notify();
    }

    /// <summary>Claude Code 연결을 끊음 — 붙잡아 둔 지시 대기 훅을 모두 빈 답으로 놓아준다(다시 붙지 않고 끝난다).</summary>
    public void ReleaseListeners()
    {
        lock (_lock)
        {
            foreach (var l in _listeners.Values) l.Tcs.TrySetResult(null);
            _listeners.Clear();
        }
        Notify();
    }

    /// <summary>세션을 닫음(SessionEnd 훅) — 붙잡아 둔 훅·못 건넨 지시를 정리한다.</summary>
    public void OnSessionEnd(string sid)
    {
        ClearStopFlag(sid);
        lock (_lock)
        {
            if (_listeners.Remove(sid, out var l)) l.Tcs.TrySetResult(null);
            _closed.Remove(sid);
            _queued.Remove(sid);
            _said.Remove(sid);
            _replies.Remove(sid);
        }
        Notify();
    }

    /// <summary>
    /// 화면·휴대폰에 보낼 상태: {installed, away, since, idle, auto, s:{세션:{listen, asks:[{id,text,detail,t}], said:{text,t,state}, reply:{text,t}}},
    /// sched:[{id,sid,text,at,fail?}] 예약 목록, schedAck:[{id,ok}] 휴대폰이 건 예약을 받았는지}.
    /// idle: PC 를 아무도 안 쓰는 중(휴대폰이 자리 비움을 켤 수 있음), auto: 입력이 없으면 몇 분 뒤 저절로 자리 비움(0 = 끔).
    /// 세션 상태는 원격이 켜져 있을 때만 싣는다(Claude 의 답 글이 들어 있어서).
    /// </summary>
    public string StateJson()
    {
        bool installed = Installed;
        var sched = installed ? Schedule?.Items : null;   // _lock 밖에서(ScheduleFromPhone 참고)
        lock (_lock)
        {
            var s = new Dictionary<string, object>();
            {
                var ids = _listeners.Keys.Concat(_approvals.Values.Select(a => a.Sid)).Concat(_said.Keys).Concat(_replies.Keys).ToHashSet(StringComparer.Ordinal);
                foreach (var sid in ids)
                {
                    if (!installed && !sid.StartsWith("mcp_", StringComparison.OrdinalIgnoreCase)) continue;
                    var asks = _approvals.Values.Where(a => a.Sid == sid).OrderBy(a => a.SinceUtc)
                        .Select(a => new { id = a.Id, kind = a.Kind, text = a.Text, detail = a.Detail, options = a.Options, diff = a.Diff, t = SnapshotBuilder.Ms(a.SinceUtc) }).ToList();
                    s[sid] = new
                    {
                        listen = _listeners.ContainsKey(sid),
                        asks,
                        said = _said.TryGetValue(sid, out var said) ? new { text = ToolCatalog.ClipMultiline(said.Text, MaxText), t = SnapshotBuilder.Ms(said.Utc), state = said.State } : null,
                        reply = _replies.TryGetValue(sid, out var r) ? new { text = r.Text, t = SnapshotBuilder.Ms(r.Utc) } : null,
                    };
                }
            }
            return JsonSerializer.Serialize(new { installed, away = _away && installed, since = SnapshotBuilder.Ms(_awaySinceUtc),
                                                  idle = _pcIdle && installed, auto = _autoMinutes, s,
                                                  sched = sched?.Select(x => new { id = x.Id, sid = x.Sid, text = x.Text, at = x.At, fail = x.Fail }),
                                                  schedAck = _schedAcks.Select(x => new { id = x.Id, ok = x.Ok }) }, JsonOptions);
        }
    }

    // ───────────────────────── 글 만들기 ─────────────────────────

    /// <summary>listen 훅이 Claude 에게 건네는 글(종료 코드 2 의 stderr → 시스템 알림으로 Claude 에게 감).</summary>
    private static string Instruction(string text) =>
        L.T($"{TagKo} 사용자가 보내온 지시입니다. 사용자의 메시지로 받아 처리해 주세요.\n\n{text}",
            $"{TagEn} The user sent this instruction. Treat it as the user's message.\n\n{text}");

    /// <summary>기록 파일의 메시지에서 휴대폰·미니펫 지시 글만 뽑는다(없으면 null).</summary>
    public static string? ExtractInstruction(string raw)
    {
        int at = raw.IndexOf(TagKo, StringComparison.Ordinal);
        if (at < 0) at = raw.IndexOf(TagEn, StringComparison.Ordinal);
        if (at < 0) return null;
        int start = raw.IndexOf("\n\n", at, StringComparison.Ordinal);
        if (start < 0) return null;
        start += 2;
        int end = raw.IndexOf("</system-reminder>", start, StringComparison.Ordinal);
        var text = (end < 0 ? raw[start..] : raw[start..end]).Trim();
        return text.Length > 0 ? text : null;
    }

    // PermissionRequest 훅 응답. 글자는 모두 \uXXXX 로(ASCII) — PowerShell 훅이 콘솔 코드 페이지로 내보내도 깨지지 않게
    private static string AllowJson() =>
        """{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}""";

    private static string DenyJson(bool followUp)
    {
        var message = !followUp
            ? L.T("사용자가 Claude Office 에서 이 요청을 거절했습니다.", "The user denied this in Claude Office.")
            : L.T("사용자가 Claude Office 에서 이 요청을 거절했습니다. 대신 할 일은 사용자가 따로 보냅니다 — 다른 방법을 시도하지 말고 이번 응답을 마친 뒤 그 메시지를 기다려 주세요.",
                  "The user denied this in Claude Office. They will send what to do instead as a separate message — don't try another way; end this response and wait for it.");
        return JsonSerializer.Serialize(new
        {
            hookSpecificOutput = new { hookEventName = "PermissionRequest", decision = new { behavior = "deny", message, interrupt = false } },
        });   // 기본 인코더는 ASCII 밖의 글자를 \uXXXX 로 쓴다
    }

    private static string QuestionAnswerJson()
    {
        var message = L.T(
            "사용자가 Claude Office 에서 질문에 답을 골라 보냈습니다. 답은 따로 사용자 메시지로 바로 이어서 전달됩니다 — 다시 질문 창을 띄우지 말고 이번 응답을 마친 뒤 그 메시지를 기다려 주세요.",
            "The user answered this question in Claude Office. Their answer will arrive right away as the next user message — end this response and wait for it.");
        return JsonSerializer.Serialize(new
        {
            hookSpecificOutput = new { hookEventName = "PermissionRequest", decision = new { behavior = "deny", message, interrupt = false } },
        });
    }

    // ───────────────────────── 그 밖 ─────────────────────────

    private sealed record HookInput(string Event, string Sid, string? Tool, string? ToolText, string? Detail, string[]? Options, string? LastMessage, string? Diff);

    private static HookInput? ParseHook(byte[] body)
    {
        try
        {
            using var doc = JsonDocument.Parse(body);
            var r = doc.RootElement;
            var ev = ToolCatalog.Str(r, "hook_event_name");
            var sid = ToolCatalog.Str(r, "session_id");
            if (ev is null || sid is null) return null;
            var tool = ToolCatalog.Str(r, "tool_name");
            var input = r.TryGetProperty("tool_input", out var inp) ? inp : default;
            string? detail;
            string[]? options = null;
            string? diff = null;
            if (tool == "AskUserQuestion")
            {
                (detail, options) = ParseQuestion(input);
            }
            else
            {
                // 무엇을 허락하는지 알 수 있게: 명령은 그대로, 파일 도구는 경로
                detail = tool is null ? null
                    : ToolCatalog.Str(input, "command") ?? ToolCatalog.Str(input, "file_path") ?? ToolCatalog.Str(input, "url") ?? ToolCatalog.Str(input, "path");

                if (tool is "Edit" or "MultiEdit")
                {
                    var file = ToolCatalog.Str(input, "file_path") ?? ToolCatalog.Str(input, "path") ?? "";
                    var oldStr = ToolCatalog.Str(input, "old_string") ?? "";
                    var newStr = ToolCatalog.Str(input, "new_string") ?? "";
                    if (!string.IsNullOrEmpty(oldStr) || !string.IsNullOrEmpty(newStr))
                    {
                        diff = BuildUnifiedDiff(file, oldStr, newStr);
                    }
                }
                else if (tool is "Write")
                {
                    var file = ToolCatalog.Str(input, "file_path") ?? ToolCatalog.Str(input, "path") ?? "";
                    var content = ToolCatalog.Str(input, "content") ?? "";
                    if (!string.IsNullOrEmpty(content))
                    {
                        diff = BuildNewFileDiff(file, content);
                    }
                }
            }
            return new HookInput(ev, sid, tool, tool != null ? TranscriptParser.RedactSecrets(ToolCatalog.Describe(tool, input)) : null,
                detail != null ? ToolCatalog.Clip(TranscriptParser.RedactSecrets(detail)!, 600) : null, options,
                TranscriptParser.RedactSecrets(ToolCatalog.Str(r, "last_assistant_message")),
                TranscriptParser.RedactSecrets(diff));
        }
        catch (JsonException) { return null; }
    }

    /// <summary>AskUserQuestion 도구의 입력(questions 배열 또는 단일 question/options)에서 질문 본문과 선택지 목록을 뽑는다.</summary>
    private static (string? Detail, string[]? Options) ParseQuestion(JsonElement input)
    {
        if (input.ValueKind != JsonValueKind.Object) return (null, null);
        var questions = new List<string>();
        var opts = new List<string>();

        static void CollectOptions(JsonElement container, List<string> target)
        {
            if (!container.TryGetProperty("options", out var arr) || arr.ValueKind != JsonValueKind.Array) return;
            foreach (var item in arr.EnumerateArray())
            {
                if (target.Count >= 8) break;
                var label = item.ValueKind == JsonValueKind.String ? item.GetString()
                    : item.ValueKind == JsonValueKind.Object
                        ? (ToolCatalog.Str(item, "label") ?? ToolCatalog.Str(item, "title") ?? ToolCatalog.Str(item, "value"))
                        : null;
                if (!string.IsNullOrWhiteSpace(label))
                    target.Add(ToolCatalog.Clip(label.Trim(), 80));
            }
        }

        if (input.TryGetProperty("questions", out var qs) && qs.ValueKind == JsonValueKind.Array)
        {
            foreach (var q in qs.EnumerateArray())
            {
                if (q.ValueKind != JsonValueKind.Object) continue;
                var txt = ToolCatalog.Str(q, "question") ?? ToolCatalog.Str(q, "header") ?? ToolCatalog.Str(q, "title");
                if (!string.IsNullOrWhiteSpace(txt)) questions.Add(txt.Trim());
                if (opts.Count == 0) CollectOptions(q, opts);
            }
        }
        else
        {
            var txt = ToolCatalog.Str(input, "question") ?? ToolCatalog.Str(input, "prompt") ?? ToolCatalog.Str(input, "text");
            if (!string.IsNullOrWhiteSpace(txt)) questions.Add(txt.Trim());
            CollectOptions(input, opts);
        }

        var detail = questions.Count > 0 ? string.Join("\n", questions) : null;
        return (detail, opts.Count > 0 ? opts.ToArray() : null);
    }

    private static string BuildUnifiedDiff(string filePath, string oldStr, string newStr)
    {
        var sb = new StringBuilder();
        var fname = Path.GetFileName(filePath);
        if (string.IsNullOrEmpty(fname)) fname = filePath;
        sb.AppendLine($"--- a/{fname}");
        sb.AppendLine($"+++ b/{fname}");
        var oldLines = oldStr.Replace("\r\n", "\n").Split('\n');
        var newLines = newStr.Replace("\r\n", "\n").Split('\n');
        sb.AppendLine($"@@ -1,{Math.Max(1, oldLines.Length)} +1,{Math.Max(1, newLines.Length)} @@");
        foreach (var l in oldLines.Take(25))
            sb.AppendLine("-" + l);
        if (oldLines.Length > 25)
            sb.AppendLine($"-[... {oldLines.Length - 25} lines omitted ...]");
        foreach (var l in newLines.Take(25))
            sb.AppendLine("+" + l);
        if (newLines.Length > 25)
            sb.AppendLine($"+[... {newLines.Length - 25} lines omitted ...]");
        return sb.ToString().TrimEnd();
    }

    private static string BuildNewFileDiff(string filePath, string content)
    {
        var sb = new StringBuilder();
        var fname = Path.GetFileName(filePath);
        if (string.IsNullOrEmpty(fname)) fname = filePath;
        sb.AppendLine($"--- /dev/null");
        sb.AppendLine($"+++ b/{fname} (new file)");
        var lines = content.Replace("\r\n", "\n").Split('\n');
        sb.AppendLine($"@@ -0,0 +1,{Math.Max(1, lines.Length)} @@");
        foreach (var l in lines.Take(30))
            sb.AppendLine("+" + l);
        if (lines.Length > 30)
            sb.AppendLine($"+[... {lines.Length - 30} lines omitted ...]");
        return sb.ToString().TrimEnd();
    }

    private void Notify()
    {
        SaveHeld();
        Changed?.Invoke();
    }

    // ───────────────────────── 맡아 둔 지시 보관(held.json) ─────────────────────────

    private sealed record Held(string Sid, string Text, DateTime Utc);

    internal static readonly TimeSpan HeldMaxAge = TimeSpan.FromHours(24);   // 이보다 오래 묵은 지시는 앱을 다시 켤 때 버린다(잊은 지시가 뒤늦게 실행되지 않게)
    private readonly object _heldLock = new();
    private string? _heldSaved;   // 파일에 마지막으로 쓴 것(null = 아직 안 씀 — 켠 뒤 처음 바뀔 때 반드시 쓴다)

    /// <summary>PC 에서 보내 아직 못 건넨 지시를 원문 그대로 남긴다 — 앱을 껐다 켜도 이어서 맡아 두게. 바뀌었을 때만 쓴다.</summary>
    private void SaveHeld()
    {
        if (_heldPath is null) return;
        lock (_heldLock)
        {
            string json;
            // 휴대폰에서 보낸 것은 자리 비움과 함께 취소되는 것이라 남기지 않고, 외부 AI(mcp_)는 다시 켜면 세션 자체가 없다
            lock (_lock)
                json = JsonSerializer.Serialize(_queued.Where(kv => !kv.Key.StartsWith("mcp_", StringComparison.OrdinalIgnoreCase))
                    .SelectMany(kv => kv.Value.Where(x => x.FromPc).Select(x => new Held(kv.Key, x.Text, x.Utc))), JsonOptions);
            if (json == _heldSaved) return;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(_heldPath)!);
                File.WriteAllText(_heldPath + ".tmp", json, new UTF8Encoding(false));
                File.Move(_heldPath + ".tmp", _heldPath, overwrite: true);
                _heldSaved = json;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }
    }

    /// <summary>held.json 이 있으면 그것이 맞다 — 기록(remote.log)에서 되살린 것은 줄바꿈과 가린 글자가 원문과 다르다.</summary>
    private void RestoreHeld()
    {
        if (_heldPath is null || !File.Exists(_heldPath)) return;
        try
        {
            var saved = JsonSerializer.Deserialize<List<Held?>>(File.ReadAllText(_heldPath, Encoding.UTF8), JsonOptions) ?? [];
            _queued.Clear();
            foreach (var sid in _said.Where(kv => kv.Value.State == "queued").Select(kv => kv.Key).ToList()) _said.Remove(sid);
            foreach (var g in saved.OfType<Held>().Where(x => !string.IsNullOrEmpty(x.Sid) && !string.IsNullOrWhiteSpace(x.Text) && DateTime.UtcNow - x.Utc < HeldMaxAge).GroupBy(x => x.Sid))
            {
                var list = g.Take(5).Select(x => new QueuedMsg(x.Text, FromPc: true) { Utc = x.Utc }).ToList();
                _queued[g.Key] = list;
                _said[g.Key] = new Said(string.Join("\n\n", list.Select(x => x.Text)), list[^1].Utc, "queued");
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException) { }
    }

    /// <summary>앱을 껐다 켰을 때도 최근 1시간 안에 PC(미니펫·본창)에서 보내 아직 전달되지 않은 대기열(pc-queue)은 유지한다.</summary>
    private void RestoreRecentPcQueues()
    {
        if (_logPath is null || !File.Exists(_logPath)) return;
        try
        {
            var cutoff = DateTime.Now.AddHours(-1);
            foreach (var line in File.ReadLines(_logPath).TakeLast(200))
            {
                var parts = line.Split('\t', 4);
                if (parts.Length < 4 || !DateTime.TryParse(parts[0], out var dt) || dt < cutoff) continue;
                var what = parts[1];
                var sid = parts[2];
                var text = parts[3];
                if (what == "pc-queue" && sid.Length > 1 && !string.IsNullOrWhiteSpace(text))
                {
                    if (!_queued.TryGetValue(sid, out var list)) _queued[sid] = list = [];
                    if (list.Count < 5) list.Add(new QueuedMsg(text, FromPc: true));
                    _said[sid] = new Said(string.Join("\n\n", list.Select(x => x.Text)), dt.ToUniversalTime(), "queued");
                }
                else if (what is "deliver" or "pc-deliver" && sid.Length > 1)
                {
                    _queued.Remove(sid);
                    _said[sid] = new Said(text, dt.ToUniversalTime(), "delivered");
                }
                else if (what == "cancel-queue" && sid.Length > 1)
                {
                    _queued.Remove(sid);
                    if (_said.TryGetValue(sid, out var s) && s.State == "queued") _said.Remove(sid);
                }
                else if (what == "away-off" && text == "hooks-off")
                {
                    _queued.Clear();
                }
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    /// <summary>원격 기록(remote.log): 언제 무엇을 받아 어떻게 했는지 — 지시·승인을 나중에 확인할 수 있게.</summary>
    internal void Log(string what, string sid, string text)
    {
        if (_logPath is null) return;
        var safeText = (TranscriptParser.RedactSecrets(text) ?? text).Replace("\r", " ").Replace("\n", " ");
        var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss}\t{what}\t{sid}\t{safeText}\r\n";
        lock (_logLock)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(_logPath)!);
                var fi = new FileInfo(_logPath);
                if (fi.Exists && fi.Length > LogMaxBytes) File.Move(_logPath, Path.ChangeExtension(_logPath, ".old.log"), overwrite: true);
                File.AppendAllText(_logPath, line);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        }
    }
}

/// <summary>
/// 휴대폰에서 보낸 원격 메시지 하나(CloudSync 가 해독한 것). Kind: say(지시 — Sid 세션에 Text) | ok(승인) | no(거절, Text 는 대신 할 일) — Req 는 승인 요청 번호.
/// sched(예약 — At 시각에 Sid 세션에 Text) | unsched(예약 취소) — Req 는 예약 번호.
/// T: 보낸 시각(ms), N: 한 번만 쓰는 무작위 값(같은 메시지를 두 번 처리하지 않게).
/// </summary>
internal sealed record RemoteMsg(string Kind, string? Sid, string? Req, string? Text, long T, string? N, long At = 0);
