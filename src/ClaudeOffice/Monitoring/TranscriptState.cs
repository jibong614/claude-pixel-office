using System.Text.Json;
namespace ClaudeOffice.Monitoring;

/// <summary>결과(tool_result)를 아직 못 받은 도구 호출 = 지금 하고 있는 일.</summary>
internal sealed record PendingTool(string Id, string Name, string Text, Activity Activity, string Icon, DateTime StartUtc, string? File = null);

/// <summary>뒤에서 돌리는 일. At: 띄울 때까지 쓴 도구 수.</summary>
internal sealed record BackTask(string Id, bool Intern, string Text, DateTime StartUtc, int At);

/// <summary>다른 세션의 소식에 깨어나기 전의 모습 — 마친 시각·물음·걸린 시간의 시작점·답.</summary>
internal sealed record BeforeNews(DateTime DoneUtc, string? Ask, DateTime JobUtc, string? Reply);

/// <summary>직원 상세 패널에 보여 줄 최근 작업 한 줄.</summary>
internal sealed record LogItem(DateTime Utc, string Icon, string Text);

/// <summary>화이트보드 및 상세 패널에 보여 줄 할 일 항목.</summary>
internal sealed record TodoItem(string Content, string Status);

/// <summary>이번 지시에서 고친 파일. 줄 수는 고칠 때마다 더하고 뺀 줄의 합이고, 기록에 없으면(인턴) null.</summary>
internal sealed record ChangedFile(string Path, int? Added, int? Removed, bool IsNew, DateTime Utc);

internal enum WaitKind
{
    Permission,   // 도구 사용 승인 창
    Input,        // MCP 서버 등의 입력 요청 창
}

/// <summary>
/// 훅이 알려 준 "사람을 기다리는 중". 기록 파일에는 남지 않는 정보다.
/// 승인 대기는 기록 파일의 도구 호출(<see cref="ToolUseId"/>)과 짝지어 두고, 그 호출이 끝나면(승인·거절·중단) 내린다.
/// </summary>
internal sealed class HookWait(WaitKind kind, string? toolName, string? toolText, string text, DateTime utc)
{
    public WaitKind Kind { get; } = kind;
    public string? ToolName { get; } = toolName;   // null = 어떤 도구인지 모름(알림만 받음)
    public string? ToolText { get; } = toolText;   // 기록 파일의 도구 호출 말풍선과 같은 문구 → 짝 맞추기에 쓴다
    public string Text { get; } = text;            // 머리 위 말풍선
    public DateTime Utc { get; } = utc;
    public string? ToolUseId { get; set; }
    public string? Command { get; init; }        // 명령 실행 승인 요청이면 그 명령(ApprovalProbe)
    public DateTime ProbedUtc { get; set; }      // 마지막으로 프로세스를 살펴본 시각
}

/// <summary>
/// jsonl 기록 파일 하나(세션 또는 인턴=서브에이전트)를 읽어 쌓아 둔 상태.
/// 감시 스레드 하나에서만 만지므로 잠금을 두지 않는다.
/// </summary>
internal sealed class TranscriptState
{
    public const int RecentMax = 40;

    public TranscriptState(string filePath, string id, string? parentId)
    {
        FilePath = filePath;
        Id = id;
        ParentId = parentId;
    }

    public string FilePath { get; set; }
    public string Id { get; }

    /// <summary>인턴(서브에이전트)이면 소속 세션 ID, 일반 세션이면 null.</summary>
    public string? ParentId { get; }

    // 읽기 위치
    public long Offset;
    public bool Initialized;
    public bool IsVirtual;
    public bool NoNews;           // 자리에만 앉혀 둔 파견 직원 — 앱을 켠 뒤 온 소식이 없다(시각을 보여 주지 않는다)

    /// <summary>대화 메시지를 한 번이라도 읽었는지. 메타데이터만 있는 파일에는 책상을 만들지 않는다.</summary>
    public bool Seen;

    public DateTime StartedUtc;
    public DateTime FileWriteUtc;
    public DateTime LastEventUtc;

    // 기록에서 뽑은 정보
    public string? CustomTitle;   // /rename 으로 붙인 세션명
    public string? AiTitle;       // 자동 요약 제목
    public string? AgentName;
    public string? LastPrompt;
    public string? LastReply;     // 가장 최근 assistant 답변 요약(알림·상세 패널용)
    public string? Ask;           // 마지막 답이 나에게 묻는 말로 끝났으면 그 문장
    public string[]? Answers;     // 그 물음에 한 번 눌러 할 수 있는 답(없으면 직접 쓴다)
    public WrapUp? Wrap;          // 일을 마치며 따로 적어 둔 요약·물음·고를 답
    public string? LastThinking;  // 최근 생각(thinking) 내용
    public List<TodoItem>? Todos; // TodoWrite·계획(update_plan)에서 등록된 할 일 목록
    public bool FromPlan;         // Todos 가 계획에서 왔는지 — 계획은 지시마다 새로 세운다
    public bool PlanOld;          // 새 지시를 받아 지난 계획이 됨(다시 갱신하면 살아난다) — 화면에 내보내지 않는다
    public readonly List<ChangedFile> Changed = new();   // 이번 지시에서 고친 파일(고친 순서)
    public DateTime PromptUtc;    // 이번 지시를 받은 시각
    public DateTime JobUtc;       // 이번 지시에 걸린 시간을 재는 시작점 — 쉰 시간만큼 뒤로 밀린다(지시를 못 본 기록이면 없음)
    public DateTime JobAtUtc;     // 거기까지 잰 시각
    public readonly Dictionary<string, BackTask> Back = new(StringComparer.Ordinal);   // 뒤에서 돌려 놓고 아직 끝 신호가 없는 일
    public int ToolCalls;         // 지금까지 쓴 도구 수(뒤에서 돌린 것이 켜 둔 서버인지 가늠하는 데 쓴다)
    public DateTime BackEndUtc;   // 답을 마친 뒤 뒤의 일이 끝났다는 신호를 받은 시각
    public bool HasSecret;        // 대화 중 API 키/시크릿 누출 감지 여부
    /// <summary>LastPrompt 가 일하는 중에 끼워 넣은 말인지. 뒤따르는 last-prompt 줄은 그 전 지시라 덮어쓰지 않게 한다.</summary>
    public bool LastPromptBetween;
    public bool LastPromptFromPhone;   // 마지막 지시가 휴대폰 원격 지시(뒤따르는 last-prompt 줄은 PC 에서 친 옛 지시라 덮어쓰지 않는다)
    public string? Cwd;
    public string? Entrypoint;    // claude-vscode, cli ...
    public string? GitBranch;
    public string? Model;

    // 인턴 메타(agent-*.meta.json)
    public string? AgentType;
    public string? Description;

    // 도구를 쓰지 않을 때의 기본 상태
    public Activity BaseActivity = Activity.Idle;
    public string BaseIcon = "☕";
    public string BaseText = L.T("대기 중", "Standing by");
    public DateTime BaseSinceUtc;
    public string? LastCompletedMessageId;

    /// <summary>응답을 마친 시각. 화면이 이것으로 "결재 대기"(마쳤는데 아직 안 본 일)를 가린다. 새로 일을 시작하면 비운다.</summary>
    public DateTime DoneUtc;
    public DateTime DoneJobUtc;   // 마친 순간의 JobUtc(다음 소식이 오면 쉰 만큼 밀려 버린다)

    /// <summary>
    /// 내가 시킨 것이 아니라 다른 세션이 끝났다는 소식에 깨어나 답만 한 동안 채워 둔다. 그 답은 새로 마친 일이 아니므로 화면에는 깨어나기 전의 모습을 보낸다.
    /// 새 지시를 받거나, 깨어나서 정말 일을 하거나 물어보면 비운다.
    /// </summary>
    public BeforeNews? News;

    /// <summary>지금 지시의 단계: 0 없음, 1 파악(읽기·생각), 2 작업(수정·실행), 3 보고(응답 완료).</summary>
    public int Stage;

    /// <summary>끝난 일 목록. 아침 브리핑을 만들 때만 채운다(평소에는 null 이라 쌓지 않는다).</summary>
    public List<FinishItem>? Finished;

    /// <summary>이 기록에서 읽은 지시의 수.</summary>
    public int Prompts;

    public readonly Dictionary<string, PendingTool> Pending = new(StringComparer.Ordinal);
    public readonly List<LogItem> Recent = new();

    /// <summary>도구 이름 → 마지막으로 결과를 받은 시각. 승인 요청이 왔는데 짝인 호출이 이미 끝났는지 가리는 데 쓴다.</summary>
    public readonly Dictionary<string, DateTime> ResolvedUtc = new(StringComparer.Ordinal);

    // 훅으로 알게 된 것
    public HookWait? Wait;

    /// <summary>오늘의 근무 일지(일한 시간·지시·도구·토큰).</summary>
    public readonly DayStats Today = new();

    /// <summary>
    /// 갈라져 나온 대화(resume·fork)의 파일이 베껴 갖고 있는 앞 대화의 몫 — 원래 대화의 ID 별로.
    /// 원래 대화가 사무실에 있으면 그쪽에서 이미 세므로 더하지 않는다(<see cref="SnapshotBuilder"/>).
    /// </summary>
    public Dictionary<string, DayStats>? Copied;
    public bool LineOwn;   // 지금 읽는 줄이 이 대화의 것인가(베낀 줄은 원래 대화의 sessionId 를 갖고 있다)
    public bool Talked;    // 이 대화에서 직접 묻거나 답한 적이 있다
    /// <summary>앞 대화를 베껴 갖고만 있고, 갈라진 뒤로는 아무 말도 오가지 않았다.</summary>
    public bool OnlyCopied => Copied is { Count: > 0 } && !Talked;

    /// <summary>일한 폴더들 — 근무 일지의 "남긴 커밋"을 여기서 찾는다.</summary>
    public readonly HashSet<string> Dirs = new(StringComparer.OrdinalIgnoreCase);
    private const int MaxDirs = 400;

    /// <summary>user·assistant 줄 하나를 근무 일지에 센다. 베낀 줄은 원래 대화의 sessionId 를 그대로 갖고 있다.</summary>
    public void Count(System.Text.Json.JsonElement r, string type, DateTime ts)
    {
        if (Dirs.Count < MaxDirs) Dirs.UnionWith(CommitLog.DirsOf(r));
        // 인턴 기록의 sessionId 는 소속 세션의 것이라 견주지 않는다
        if (ParentId != null || ToolCatalog.Str(r, "sessionId") is not { Length: > 0 } sid || sid.Equals(Id, StringComparison.OrdinalIgnoreCase))
        {
            Today.Add(r, type, ts);
            return;
        }
        Copied ??= new(StringComparer.OrdinalIgnoreCase);
        if (!Copied.TryGetValue(sid, out var stats)) Copied[sid] = stats = new DayStats();
        stats.Add(r, type, ts);
        if (stats.LastContextTokens > 0) Today.LastContextTokens = stats.LastContextTokens;   // 이어받은 대화의 문맥 크기는 그대로 이어진다
    }

    /// <summary>직원이 건네준 파일(최근 것부터). 바꿀 때마다 새로 만든다.</summary>
    public (DateTime Utc, string Path, string? Caption, string Tool)[] Given = [];
    private const int MaxGiven = 12;

    public void NoteGiven(System.Text.Json.JsonElement input, string tool, string? cwd, DateTime ts)
    {
        if (input.ValueKind != JsonValueKind.Object || !input.TryGetProperty("files", out var files) || files.ValueKind != JsonValueKind.Array) return;
        var caption = ToolCatalog.Str(input, "caption") is { } c ? ToolCatalog.Clip(c, 160) : null;
        var now = files.EnumerateArray().Where(f => f.ValueKind == JsonValueKind.String).Select(f => f.GetString()!.Replace('/', '\\')).Where(f => f.Length is > 0 and < 400)
            .Select(f => f.Length > 1 && f[1] == ':' || f.StartsWith('\\') || cwd is null ? f : cwd.TrimEnd('\\', '/') + '\\' + f)
            .Select(f => (ts, f, caption, tool)).ToArray();
        // 같은 파일을 다시 건네면 나중 것만
        Given = [.. now.Concat(Given).OrderByDescending(x => x.Item1).DistinctBy(x => x.Item2, StringComparer.OrdinalIgnoreCase).Take(MaxGiven)];
    }

    /// <summary>긴 기록의 앞부분에서도 찾는다.</summary>
    public void NoteGivenIn(JsonElement line, DateTime ts)
    {
        if (!line.TryGetProperty("message", out var m) || m.ValueKind != JsonValueKind.Object || !m.TryGetProperty("content", out var content) || content.ValueKind != JsonValueKind.Array) return;
        foreach (var b in content.EnumerateArray())
            if (ToolCatalog.Str(b, "type") == "tool_use" && ToolCatalog.Str(b, "name") == "SendUserFile" && b.TryGetProperty("input", out var input))
                NoteGiven(input, ToolCatalog.Str(b, "id") ?? "", ToolCatalog.Str(line, "cwd"), ts);
    }

    /// <summary>마지막 대화 압축: 언제, 저절로였는지, 토큰이 얼마에서 얼마로 줄었는지(없으면 null).</summary>
    public (DateTime Utc, bool Auto, long From, long To)? Packed;

    public void NotePacked(JsonElement r, DateTime ts)
    {
        if (!r.TryGetProperty("compactMetadata", out var m) || m.ValueKind != JsonValueKind.Object) return;
        long from = ToolCatalog.Num(m, "preTokens"), to = ToolCatalog.Num(m, "postTokens");
        if (from <= 0 || to <= 0 || Packed?.Utc > ts) return;
        Packed = (ts, ToolCatalog.Str(m, "trigger") != "manual", from, to);
        // 다음 답이 오기 전까지 압축 전 길이가 그대로 보이지 않게(갈라져 나온 대화는 베껴 온 쪽 숫자가 다시 덮는다)
        Today.LastContextTokens = to;
        if (Copied != null) foreach (var c in Copied.Values) if (c.LastContextTokens > 0) c.LastContextTokens = to;
    }

    public DateTime EndedUtc;     // SessionEnd 를 받은 시각. 그 뒤로 대화가 이어지면(resume) 무시된다

    /// <summary>마지막으로 일한 시각. 대화 기록의 timestamp 기준(파일 수정 시각은 메타데이터 줄 때문에 부정확).</summary>
    public DateTime LastActivityUtc => LastEventUtc != default ? LastEventUtc : FileWriteUtc;

    public void SetBase(Activity activity, string icon, string text, DateTime ts)
    {
        if (activity != BaseActivity || BaseSinceUtc == default)
            BaseSinceUtc = ts;
        BaseActivity = activity;
        BaseIcon = icon;
        BaseText = text;
    }

    public void Log(DateTime ts, string icon, string text)
    {
        Recent.Add(new LogItem(ts, icon, text));
        if (Recent.Count > RecentMax)
            Recent.RemoveRange(0, Recent.Count - RecentMax);
    }
}
