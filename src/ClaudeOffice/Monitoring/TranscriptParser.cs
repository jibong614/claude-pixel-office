using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ClaudeOffice.Monitoring;

/// <summary>
/// Claude Code 대화 기록(jsonl) 한 줄을 읽어 <see cref="TranscriptState"/>에 반영한다.
///
/// 기록에서 쓰는 줄 종류
///   user       : 사람의 지시(text) 또는 도구 결과(tool_result)
///   assistant  : 생각(thinking) / 답변(text) / 도구 호출(tool_use). 블록 하나가 한 줄이고 stop_reason이 함께 붙는다
///   custom-title, ai-title, agent-name, last-prompt : 이름표에 쓸 정보
///   system     : 대화 압축(compact_boundary) 등
/// </summary>
internal static partial class TranscriptParser
{
    // <system-reminder>…</system-reminder>, <command-name>…</command-name> 같은 주입 블록
    [GeneratedRegex(@"<([a-zA-Z][\w-]*)\b[^>]*>.*?</\1>", RegexOptions.Singleline, matchTimeoutMilliseconds: 200)]
    private static partial Regex TagBlock();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();

    // API 키/토큰/비밀키 누출 감지 패턴 (sk-, AKIA, ghp_, xox-, PRIVATE KEY)
    [GeneratedRegex(@"(?:sk-(?:ant-|proj-)?[a-zA-Z0-9_\-]{20,}|AKIA[0-9A-Z]{16}|gh[pous]_[a-zA-Z0-9]{36}|xox[baprs]-[0-9a-zA-Z]{10,48}|-----BEGIN (?:RSA|EC|DSA|OPENSSH) PRIVATE KEY-----)", RegexOptions.Compiled, matchTimeoutMilliseconds: 200)]
    private static partial Regex SecretPattern();

    /// <summary>API 키·토큰·개인키 패턴을 [REDACTED] 로 마스킹한다.</summary>
    public static string? RedactSecrets(string? text)
    {
        if (string.IsNullOrEmpty(text)) return text;
        try
        {
            return SecretPattern().Replace(text, "[REDACTED]");
        }
        catch (RegexMatchTimeoutException)
        {
            return text;
        }
    }

    private static void CheckSecret(TranscriptState s, string? text)
    {
        if (s.HasSecret || string.IsNullOrEmpty(text)) return;
        try
        {
            if (SecretPattern().IsMatch(text))
                s.HasSecret = true;
        }
        catch (RegexMatchTimeoutException) { }
    }

    public static void Apply(TranscriptState s, ReadOnlyMemory<byte> line)
    {
        using var doc = JsonDocument.Parse(line);
        var r = doc.RootElement;
        if (r.ValueKind != JsonValueKind.Object) return;

        // Antigravity JSONL 로그 검사: step_index 또는 source 필드 존재 여부
        if (r.TryGetProperty("step_index", out _) || (r.TryGetProperty("source", out var src) && src.GetString() is "MODEL" or "USER_EXPLICIT" or "SYSTEM"))
        {
            ApplyAntigravity(s, r);
            return;
        }

        var type = Str(r, "type");
        if (type is null) return;
        var ts = Time(r) ?? s.FileWriteUtc;

        switch (type)
        {
            case "custom-title": s.CustomTitle = Str(r, "customTitle") ?? s.CustomTitle; return;
            case "ai-title": s.AiTitle = Str(r, "aiTitle") ?? s.AiTitle; return;
            case "agent-name": s.AgentName = Str(r, "agentName") ?? s.AgentName; return;
            case "last-prompt": if (!s.LastPromptFromPhone && !s.LastPromptBetween) s.LastPrompt = CleanPrompt(Str(r, "lastPrompt")) ?? s.LastPrompt; return;
            case "user": Common(s, r, ts); s.Count(r, type, ts); OnUser(s, r, ts); return;
            case "assistant": Common(s, r, ts); s.Count(r, type, ts); OnAssistant(s, r, ts); return;
            case "attachment" when Between(r) is { } said: Common(s, r, ts); s.Count(r, "user", ts); OnBetween(s, said, ts); return;
            case "system": OnSystem(s, r, ts); return;
            case "queue-operation": BackEnded(s, Str(r, "content"), ts); return;   // 뒤에서 돌리던 일이 끝난 신호는 이 줄로 먼저 온다
        }
    }

    private static void Common(TranscriptState s, JsonElement r, DateTime ts)
    {
        s.Seen = true;
        if (ts > s.LastEventUtc) s.LastEventUtc = ts;
        CountJob(s, ts);
        s.Cwd = Str(r, "cwd") ?? s.Cwd;
        s.LineOwn = Str(r, "sessionId") is not { Length: > 0 } sid || sid.Equals(s.Id, StringComparison.OrdinalIgnoreCase);
        s.Entrypoint = Str(r, "entrypoint") ?? s.Entrypoint;
        s.GitBranch = Str(r, "gitBranch") ?? s.GitBranch;
    }

    internal static readonly TimeSpan JobGap = TimeSpan.FromMinutes(30);   // 근무 일지(DayStats)와 같은 기준

    /// <summary>
    /// 지시 하나에 걸린 시간은 지시부터 답까지지만, 그 사이 쉰 것은 뺀다: 30분 넘게 조용했거나(승인 창을 두고 퇴근, PC 절전),
    /// 답을 마치고 쉬다가 알림을 받고 다시 깨어난 때. 뒤에서 돌린 일을 기다린 것은 쉰 것이 아니다.
    /// </summary>
    private static void CountJob(TranscriptState s, DateTime ts)
    {
        if (s.JobUtc == default || ts <= s.JobAtUtc) return;
        var gap = ts - s.JobAtUtc;
        bool rested = s.DoneUtc != default && s.JobAtUtc <= s.DoneUtc && s.Back.Count == 0 && s.BackEndUtc < s.DoneUtc;   // 깨어난 뒤 첫 답까지는 일한 것
        if (rested || gap > JobGap) s.JobUtc += gap;
        s.JobAtUtc = ts;
    }

    private static void OnUser(TranscriptState s, JsonElement r, DateTime ts)
    {
        if (Bool(r, "isMeta")) return;   // 스킬 본문 등 사람이 쓰지 않은 메시지
        if (Bool(r, "isCompactSummary"))
        {
            s.Log(ts, "📦", L.T("대화 압축 후 이어서 진행", "Continuing after compaction"));
            return;
        }
        if (!r.TryGetProperty("message", out var msg) || msg.ValueKind != JsonValueKind.Object
            || !msg.TryGetProperty("content", out var content)) return;

        if (content.ValueKind == JsonValueKind.String)
        {
            OnPrompt(s, content.GetString(), ts);
            return;
        }
        if (content.ValueKind != JsonValueKind.Array) return;

        bool gotResult = false;
        foreach (var b in content.EnumerateArray())
        {
            switch (Str(b, "type"))
            {
                case "tool_result":
                    gotResult = true;
                    var id = Str(b, "tool_use_id");
                    if (id is null || !s.Pending.Remove(id, out var p)) break;
                    s.ResolvedUtc[p.Name] = ts;
                    if (Bool(b, "is_error"))
                    {
                        if (p.Name == "SendUserFile") s.Given = [.. s.Given.Where(g => g.Tool != id)];
                        if (p.Name == ToolCatalog.WrapTool) s.Wrap = null;
                        var body = TextOf(b, "content") ?? "";
                        var phone = body.Contains("(Claude Office 원격)", StringComparison.Ordinal) || body.Contains("(Claude Office remote)", StringComparison.Ordinal);
                        var rejected = phone
                                       || body.Contains("doesn't want to proceed", StringComparison.OrdinalIgnoreCase)
                                       || body.Contains("rejected", StringComparison.OrdinalIgnoreCase);
                        s.Log(ts, rejected ? "🚫" : "❌", $"{p.Text} — {(phone ? L.T("휴대폰에서 거절", "denied from the phone") : rejected ? L.T("거절됨", "rejected") : L.T("실패", "failed"))}");
                    }
                    else if (p.File is { Length: > 0 } file) NoteChange(s, file, r, ts);
                    else NoteBack(s, p, r, ts);
                    break;
                case "text":
                    OnPrompt(s, Str(b, "text"), ts);
                    break;
            }
        }

        // 결과를 받았고 더 기다릴 도구가 없으면 다음 행동을 고민하는 중
        if (gotResult && s.Pending.Count == 0)
            s.SetBase(Activity.Thinking, "💭", L.T("생각 중", "Thinking"), ts);
    }

    /// <summary>
    /// 직원이 일하는 중에 사람이 끼워 넣은 말이면 그 글, 아니면 null. 보통 지시와 달리 user 줄이 아니라 queued_command 첨부로만 남는다.
    /// 뒤에서 돌던 일의 알림이나 다른 직원이 보낸 말도 같은 모양으로 오므로 보낸 이(origin)를 본다.
    /// </summary>
    internal static string? Between(JsonElement r)
    {
        if (Str(r, "type") != "attachment" || Bool(r, "isMeta") || !r.TryGetProperty("attachment", out var a) || a.ValueKind != JsonValueKind.Object
            || Str(a, "type") != "queued_command" || Str(a, "commandMode") is { } mode && mode != "prompt" || Bool(a, "isMeta")
            || a.TryGetProperty("origin", out var from) && from.ValueKind == JsonValueKind.Object && Str(from, "kind") is { } kind && kind != "human"
            || !a.TryGetProperty("prompt", out var p)) return null;
        var text = p.ValueKind == JsonValueKind.String ? p.GetString()
            : p.ValueKind == JsonValueKind.Array ? string.Join("\n", p.EnumerateArray().Where(b => Str(b, "type") == "text").Select(b => Str(b, "text"))) : null;
        return string.IsNullOrWhiteSpace(text) || CleanPrompt(text) is null ? null : text;   // 그림만 보냈거나 태그만 있음
    }

    /// <summary>하던 일에 보탠 말 — 마지막 지시로 보여 주되 진행 단계와 고친 파일은 이어 간다.</summary>
    private static void OnBetween(TranscriptState s, string raw, DateTime ts)
    {
        if (s.DoneUtc != default || s.Stage == 0) OnPrompt(s, raw, ts);   // 일이 끝난 뒤에 닿았으면 새 지시
        else if (CleanPrompt(raw) is { } clean)
        {
            CheckSecret(s, raw);
            s.LastPrompt = clean;
            s.LastPromptFromPhone = false;
            s.Prompts++;
            s.Ask = null;
            s.Wrap = null;
            s.News = null;
            s.Log(ts, "📨", L.T("하는 중에 보탠 말: ", "Added while working: ") + ToolCatalog.Clip(clean, 60));
        }
        s.LastPromptBetween = true;
    }

    /// <summary>이 직원이 띄운 다른 세션이 한 차례를 마쳤다고 데스크톱 앱이 넣어 주는 소식인가. 사람이 쓴 글은 들어 있지 않다.</summary>
    private static bool IsSessionNews(string raw) =>
        raw.Contains("<side-sessions-event>", StringComparison.Ordinal) || raw.Contains("finished a turn. Its Claude Code session", StringComparison.Ordinal);

    /// <summary>소식에 깨어나 한 것이 읽고 전하는 데서 그치지 않고 시킨 일을 이어 간 것인가.</summary>
    private static bool IsRealWork(string tool, Activity act, JsonElement input) =>
        ToolCatalog.IsEditTool(tool) || act == Activity.Delegating || tool.EndsWith("__start_session", StringComparison.Ordinal)
        || tool is "Bash" or "PowerShell" && Str(input, "command") is { } c && GitWrite().IsMatch(c);

    [GeneratedRegex(@"\bgit\b[^|;&\n]*\s(?:commit|push|merge|tag)\b")]
    private static partial Regex GitWrite();

    private static void OnPrompt(TranscriptState s, string? raw, DateTime ts)
    {
        if (string.IsNullOrWhiteSpace(raw)) return;
        CheckSecret(s, raw);
        BackEnded(s, raw, ts);

        if (raw.TrimStart().StartsWith("[Request interrupted", StringComparison.Ordinal))
        {
            s.Pending.Clear();
            s.DoneUtc = default;
            s.Stage = 0;
            s.SetBase(Activity.Idle, "⏹️", L.T("중단됨", "Stopped"), ts);
            s.Log(ts, "⏹️", L.T("작업이 중단됨", "Interrupted"));
            return;
        }

        // 자리 비움 원격: 휴대폰 지시는 훅이 깨운 시스템 알림 안에 들어 있다(태그를 지우면 사라지므로 먼저 꺼낸다)
        if (Remote.RemoteHub.ExtractInstruction(raw) is { } fromPhone)
        {
            s.LastPrompt = "📱 " + ToolCatalog.Clip(Spaces().Replace(fromPhone, " "), 300);
            s.LastPromptFromPhone = true;
            s.LastPromptBetween = false;
            s.Prompts++;
            s.DoneUtc = default;
            s.Stage = 1;
            s.PlanOld = s.FromPlan;
            StartChanges(s, ts);
            s.SetBase(Activity.Thinking, "💭", L.T("생각 중", "Thinking"), ts);
            s.Log(ts, "📱", L.T("휴대폰 지시: ", "From the phone: ") + ToolCatalog.Clip(fromPhone, 60));
            return;
        }

        var clean = CleanPrompt(raw);
        if (clean is null)   // 슬래시 명령·시스템 알림처럼 태그만 있는 메시지
        {
            if (raw.Contains("<task-notification>", StringComparison.Ordinal)) s.News = null;   // 시킨 일의 나머지가 끝난 것
            else if (IsSessionNews(raw) && (s.DoneUtc != default || s.Stage == 0)) s.News ??= new BeforeNews(s.DoneUtc, s.Ask, s.DoneJobUtc, s.LastReply);
            return;
        }
        s.Talked |= s.LineOwn;

        s.LastPrompt = clean;
        s.LastPromptFromPhone = s.LastPromptBetween = false;
        s.Prompts++;
        s.DoneUtc = default;
        s.Stage = 1;
        s.PlanOld = s.FromPlan;
        StartChanges(s, ts);
        s.SetBase(Activity.Thinking, "💭", L.T("생각 중", "Thinking"), ts);
        s.Log(ts, "📨", L.T("지시: ", "Prompt: ") + ToolCatalog.Clip(clean, 60));
    }

    /// <summary>멈춘 까닭을 사람이 할 일이 보이는 말로. 종류(error)가 없거나 처음 보는 것이면 본문에서 찾고, 그래도 모르면 "오류로 멈춤".</summary>
    private static string FailText(string? error, string message)
    {
        bool Has(string word) => (error ?? "").Contains(word, StringComparison.OrdinalIgnoreCase) || message.Contains(word, StringComparison.OrdinalIgnoreCase);
        if (Has("authenticat") || Has("/login")) return L.T("로그인이 풀려 멈춤", "Stopped: login needed");
        if (Has("rate_limit") || Has("usage limit") || Has("hit your limit")) return L.T("사용 한도에 걸려 멈춤", "Stopped: usage limit");
        if (Has("overloaded") || Has("server_error")) return L.T("서버 문제로 멈춤", "Stopped: server problem");
        return L.T("오류로 멈춤", "Stopped by an error");
    }

    private static void OnAssistant(TranscriptState s, JsonElement r, DateTime ts)
    {
        s.Talked |= s.LineOwn;
        if (!r.TryGetProperty("message", out var msg) || msg.ValueKind != JsonValueKind.Object) return;

        var model = Str(msg, "model");
        if (model != null && model != "<synthetic>") s.Model = model;

        if (Bool(r, "isApiErrorMessage"))
        {
            s.Pending.Clear();
            s.DoneUtc = default;
            s.Stage = 0;
            var why = msg.TryGetProperty("content", out var ec) && ec.ValueKind == JsonValueKind.Array
                ? string.Join(" ", ec.EnumerateArray().Select(b => Str(b, "text")).Where(t => !string.IsNullOrWhiteSpace(t))) : "";
            var stopped = FailText(Str(r, "error"), why);
            s.SetBase(Activity.Failed, "⚠️", stopped, ts);
            s.Finished?.Add(new FinishItem(s.Prompts, Str(msg, "id"), ts, s.LastPrompt, null, stopped));
            s.Log(ts, "⚠️", why.Length > 0 ? $"{stopped} — {ToolCatalog.Clip(Spaces().Replace(why, " "), 80)}" : stopped);
            return;
        }

        // 지시 없이 다시 움직이는 경우(뒤에서 돌리던 일이 끝나 깨어남)도 새로 일하는 것으로 본다
        s.DoneUtc = default;
        if (s.Stage is 0 or 3) s.Stage = 1;

        bool hasToolUse = false;
        if (msg.TryGetProperty("content", out var content) && content.ValueKind == JsonValueKind.Array)
        {
            foreach (var b in content.EnumerateArray())
            {
                switch (Str(b, "type"))
                {
                    case "thinking":
                    case "redacted_thinking":
                        s.SetBase(Activity.Thinking, "💭", L.T("생각 중", "Thinking"), ts);
                        var thTxt = Str(b, "thinking") ?? Str(b, "text");
                        if (!string.IsNullOrWhiteSpace(thTxt))
                        {
                            s.LastThinking = ToolCatalog.Clip(thTxt.Trim(), 1200);
                            CheckSecret(s, thTxt);
                        }
                        break;

                    case "text":
                        if (Str(b, "text") is { } ansTxt && !string.IsNullOrWhiteSpace(ansTxt))
                        {
                            s.SetBase(Activity.Talking, "💬", L.T("답변 쓰는 중", "Writing an answer"), ts);
                            s.LastReply = ToolCatalog.ClipMultiline(ansTxt.Trim(), SnapshotBuilder.ReplyMax);
                            NoteAsk(s, ansTxt);
                            CheckSecret(s, ansTxt);
                        }
                        break;

                    case "tool_use":
                    {
                        hasToolUse = true;
                        s.ToolCalls++;
                        s.Ask = null;   // 답 하나가 여러 줄로 나뉘어 오므로 줄마다 지우면 안 된다
                        s.Wrap = null;
                        var name = Str(b, "name") ?? "도구";
                        var id = Str(b, "id") ?? Guid.NewGuid().ToString("N");
                        var input = b.TryGetProperty("input", out var inp) ? inp : default;
                        if (input.ValueKind != JsonValueKind.Undefined)
                            CheckSecret(s, input.GetRawText());
                        if (name is "TodoWrite" or "TaskCreate" or "TaskUpdate" or "TaskList")
                        {
                            if (input.ValueKind == JsonValueKind.Object && input.TryGetProperty("todos", out var todoArr) && todoArr.ValueKind == JsonValueKind.Array)
                            {
                                var list = new List<TodoItem>();
                                foreach (var item in todoArr.EnumerateArray())
                                {
                                    var itemContent = Str(item, "content") ?? Str(item, "text") ?? Str(item, "task") ?? Str(item, "subject");
                                    var status = Str(item, "status") ?? "pending";
                                    if (!string.IsNullOrWhiteSpace(itemContent))
                                        list.Add(new TodoItem(ToolCatalog.Clip(itemContent, 80), status));
                                }
                                if (list.Count > 0)
                                    (s.Todos, s.FromPlan, s.PlanOld) = (list, false, false);
                            }
                        }
                        if (name == "SendUserFile") s.NoteGiven(input, id, s.Cwd, ts);
                        if (name == ToolCatalog.WrapTool) s.Wrap = QuickAnswers.WrapOf(input);
                        if (name is "TaskStop" or "KillShell" && (Str(input, "task_id") ?? Str(input, "shell_id")) is { } stopped) s.Back.Remove(stopped);
                        var (act, icon) = ToolCatalog.Classify(name);
                        var text = ToolCatalog.Describe(name, input);
                        if (s.News != null && IsRealWork(name, act, input)) s.News = null;
                        string? step = name == ToolCatalog.PlanTool ? ApplyPlan(s, input) : null;
                        if (act is Activity.Writing or Activity.Running or Activity.Delegating or Activity.Working) s.Stage = 2;
                        s.Pending[id] = new PendingTool(id, name, text, act, icon, ts, ToolCatalog.IsEditTool(name) ? Str(input, "file_path") ?? Str(input, "notebook_path") : null);
                        s.Log(ts, icon, step ?? ToolCatalog.Detail(name, input));   // 기록에는 한글로 바꾸며 빠진 원래 설명도
                        break;
                    }

                    case "server_tool_use":   // 서버에서 바로 끝나는 도구(웹 검색 등) — 결과 줄이 따로 없으니 기록만
                    {
                        var name = Str(b, "name") == "web_search" ? "WebSearch" : (Str(b, "name") ?? "도구");
                        var input = b.TryGetProperty("input", out var inp) ? inp : default;
                        var (_, icon) = ToolCatalog.Classify(name);
                        s.Log(ts, icon, ToolCatalog.Detail(name, input));
                        break;
                    }
                }
            }
        }

        // 도구 호출 없이 끝난 메시지 = 응답 완료, 대기 상태
        var stop = Str(msg, "stop_reason");
        if (!hasToolUse && stop is "end_turn" or "stop_sequence" or "max_tokens" or "refusal")
        {
            s.Pending.Clear();
            (s.DoneUtc, s.DoneJobUtc) = (ts, s.JobUtc);
            s.Stage = 3;
            // 마지막 단계만 남긴 채 답을 마쳤으면 그 단계도 끝난 것(마지막에는 따로 갱신하지 않는다). 더 남았으면 그대로 둔다
            if (s is { FromPlan: true, PlanOld: false, Todos: { Count: > 0 } plan } && plan[^1].Status == "in_progress" && plan.SkipLast(1).All(x => x.Status == "completed"))
                s.Todos = [.. plan.SkipLast(1), plan[^1] with { Status = "completed" }];
            s.SetBase(Activity.Idle, "☕", L.T("대기 중", "Standing by"), ts);
            var mid = Str(msg, "id");
            if (s.News is null) s.Finished?.Add(new FinishItem(s.Prompts, mid, ts, s.LastPrompt, s.LastReply, null));
            if (mid is null || mid != s.LastCompletedMessageId)
            {
                s.LastCompletedMessageId = mid;
                var summary = !string.IsNullOrWhiteSpace(s.LastReply) ? " — " + ToolCatalog.Clip(AskMarks().Replace(s.LastReply, ""), 60) : "";
                s.Log(ts, "✅", L.T("응답 완료", "Reply finished") + summary);
            }
        }
    }

    /// <summary>마친 답의 물음과, 바로 누를 수 있는 답. 직원이 물음을 따로 적어 두었으면(마무리 도구) 그것을 쓴다.</summary>
    private static void NoteAsk(TranscriptState s, string text)
    {
        s.Ask = s.Wrap?.Ask ?? AskOf(text);
        if (s.Ask != null) s.News = null;
        s.Answers = s.Ask is null ? null : s.Wrap is { Answers.Length: > 0 } w ? w.Answers : QuickAnswers.For(s.Ask, s.Wrap?.Ask ?? text);
    }

    private const int AskMax = 160;

    /// <summary>
    /// 답의 마지막 줄에서 묻고 있으면 그 말을 앞 문장과 함께(길면 물음에 가까운 것부터) 그대로 돌려준다. 아니면 null.
    /// 물은 뒤 고를 것을 늘어놓거나 다른 문단을 덧붙였으면 끝의 몇 줄을 거슬러 본다 — 거기서는 "할까요?"·"할지 정해 주세요"처럼 분명히 묻는 것만.
    /// 물음표가 없으면 "알려 주세요"·"정해 주세요"처럼 답을 달라는 말만 — "필요하면 말씀해 주세요" 같은 인사말은 뺀다.
    /// </summary>
    internal static string? AskOf(string text)
    {
        var lines = text.TrimEnd().Split('\n');
        if (AskIn(lines[^1]) is { } said) return said;
        string? item = null;
        bool Item(int i) => AskItem().IsMatch(lines[i]);
        for (int i = lines.Length - 1; i >= 0 && lines.Length - i <= AskLines && !lines[i].TrimStart().StartsWith("```", StringComparison.Ordinal); i--)
        {
            if (lines[i].Trim().Length == 0) continue;
            if (Item(i)) { item = AskIn(lines[i], only: true) ?? item; continue; }   // "정하실 것" 목록 — 맨 위의 것부터
            int next = i + 1;
            while (next < lines.Length && lines[next].Trim().Length == 0) next++;
            bool list = next < lines.Length && Item(next);
            if (next < lines.Length && (list || next > i + 1) && AskIn(lines[i], only: !list) is { } asked) return asked;
            if (item != null) return item;
        }
        return item;
    }

    /// <param name="only">"할까요?"·"할지 정해 주세요"처럼 분명히 묻는 것만.</param>
    private static string? AskIn(string line, bool only = false)
    {
        var last = line.Trim();
        if (last.Length == 0 || last[0] is '|' or '#' || last.StartsWith("```", StringComparison.Ordinal)) return null;
        if (only) last = AskLead().Replace(last, "");
        last = AskMarks().Replace(last, "").Trim();
        var parts = SentenceEnds().Split(last);
        int at = Array.FindLastIndex(parts, only ? Clearly : Asks);
        // 물음 뒤에 한두 마디 덧붙인 것까지("고칠까요? 다른 것은 건드리지 않습니다."). "할까요?"는 설명이 더 길게 붙어도 묻는 말이다
        if (at < 0 || at < parts.Length - 3 && (at = Array.FindLastIndex(parts, Clearly)) < 0) return null;
        var said = string.Join(" ", parts[at..]);
        for (int i = at - 1; i >= 0 && said.Length + parts[i].Length < AskMax; i--) said = parts[i] + " " + said;
        return ToolCatalog.Clip(said, AskMax + 40);

        static bool Clearly(string x) => AskWhether().IsMatch(Bare(x)) || Bare(x).EndsWith("까요?", StringComparison.Ordinal) && Asks(x) && !x.StartsWith("왜 ", StringComparison.Ordinal);
    }

    internal static string Bare(string x) => x.TrimEnd(' ', '"', '”', '\'', '’', ')', ']');

    /// <summary>묻거나 답을 달라는 문장인가.</summary>
    private static bool Asks(string x)
    {
        x = Bare(x);
        if (x.EndsWith('?') || x.EndsWith('？')) return !AskGreeting().IsMatch(x);
        return AskWhether().IsMatch(x) || AskPlease().IsMatch(x) && !AskPolite().IsMatch(x);
    }

    /// <summary>글에 든 물음들(코드 상자 안은 빼고, 서식 기호는 떼고).</summary>
    internal static List<string> QuestionsIn(string text)
    {
        var found = new List<string>();
        bool code = false;
        foreach (var line in text.Split('\n'))
        {
            if (line.TrimStart().StartsWith("```", StringComparison.Ordinal)) { code = !code; continue; }
            if (!code) found.AddRange(SentenceEnds().Split(AskMarks().Replace(AskLead().Replace(line.Trim(), ""), "").Trim()).Where(Asks));
        }
        return found;
    }

    private const int AskLines = 14;
    [GeneratedRegex(@"^\s*\||^\s*(?:[-*•]|\d{1,2}[.)]|[①-⑳]|[A-Za-z가-힣][.)])\s*\S|^\s{2,}\S")] private static partial Regex AskItem();
    [GeneratedRegex(@"^(?:[-*•]|\d{1,2}[.)])\s+")] private static partial Regex AskLead();
    [GeneratedRegex(@"\*\*|__|`|^(?:[-*>]\s+|#+\s+)")] private static partial Regex AskMarks();
    [GeneratedRegex(@"(?<=[.!?？。])(?:(?<!\d\.)\s+|\s+(?=\D))")] private static partial Regex SentenceEnds();
    [GeneratedRegex(@"(?:알려|정해|골라|선택해|답해)\s?(?:주세요|주십시오)[.!]?$")] private static partial Regex AskPlease();
    /// <summary>"고칠지 말씀해 주세요" — 앞에 "면"이 있어도(그렇다면 얼마로 할지…) 정해 달라는 말이다.</summary>
    [GeneratedRegex(@"[가-힣]지(?:를|도|만)?\s(?:먼저\s|꼭\s)?(?:알려|정해|골라|선택해|답해|말씀해)\s?(?:주세요|주십시오)[.!]?$|\blet me know (?:which|whether|what|how)\b.*[.!]$", RegexOptions.IgnoreCase)] private static partial Regex AskWhether();
    [GeneratedRegex(@"면[,\s]")] private static partial Regex AskPolite();
    /// <summary>일을 마친 뒤의 인사("무엇을 도와드릴까요?", "Anything else?") — 답을 기다리는 것이 아니다.</summary>
    [GeneratedRegex(@"(?:무엇|뭐|뭘|어떤 (?:일|것|작업)|더)[^.?]{0,12}도와\s?드릴까요\?$|\b(?:anything else|(?:what|how) (?:can|may|would you like) (?:I|me to) (?:help|do|work)\b[^?]{0,40})\?$", RegexOptions.IgnoreCase)] private static partial Regex AskGreeting();

    /// <summary>도구를 뒤에서 돌려 놓았으면(명령·인턴) 적어 둔다. 인턴의 기록에는 끝 신호가 없어 직원 것만.</summary>
    private static void NoteBack(TranscriptState s, PendingTool p, JsonElement r, DateTime ts)
    {
        if (s.ParentId != null || !r.TryGetProperty("toolUseResult", out var res) || res.ValueKind != JsonValueKind.Object) return;
        if (Str(res, "backgroundTaskId") is { Length: > 0 } id) s.Back[id] = new BackTask(id, false, p.Text, ts, s.ToolCalls);
        else if (Bool(res, "isAsync") && Str(res, "agentId") is { Length: > 0 } agent) s.Back[agent] = new BackTask(agent, true, p.Text, ts, s.ToolCalls);
    }

    /// <summary>뒤에서 돌리던 일이 끝났다는 알림이면 목록에서 뺀다. 이미 답을 마친 뒤라면 곧 깨어나 결과를 보고 이어서 일한다.</summary>
    private static void BackEnded(TranscriptState s, string? raw, DateTime ts)
    {
        if (s.Back.Count == 0 || raw is null || !raw.Contains("<task-notification>", StringComparison.Ordinal)) return;
        foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(raw, "<task-id>([^<]+)</task-id>"))
            if (s.Back.Remove(m.Groups[1].Value) && s.DoneUtc != default) s.BackEndUtc = ts;
    }

    /// <summary>새 지시를 받으면 고친 파일을 처음부터 다시 센다.</summary>
    private static void StartChanges(TranscriptState s, DateTime ts)
    {
        s.Changed.Clear();
        s.PromptUtc = s.JobUtc = s.JobAtUtc = ts;
        s.Ask = null;
        s.Wrap = null;
        s.News = null;
    }

    /// <summary>파일 하나를 고친 결과를 적는다. 줄 수는 기록에 있는 것(structuredPatch)만 쓰고, 없으면 모르는 채로 둔다.</summary>
    private static void NoteChange(TranscriptState s, string file, JsonElement r, DateTime ts)
    {
        file = file.Replace('/', '\\');
        if (file.Contains(@"\Local\Temp\", StringComparison.OrdinalIgnoreCase)) return;   // 잠깐 쓰고 버리는 파일
        int? add = null, del = null;
        bool isNew = false;
        if (r.TryGetProperty("toolUseResult", out var res) && res.ValueKind == JsonValueKind.Object)
        {
            isNew = Str(res, "type") == "create";
            if (isNew && Str(res, "content") is { } body)
                (add, del) = (body.Length == 0 ? 0 : body.TrimEnd('\n').Count(c => c == '\n') + 1, 0);
            else if (res.TryGetProperty("structuredPatch", out var hunks) && hunks.ValueKind == JsonValueKind.Array)
            {
                (add, del) = (0, 0);
                foreach (var h in hunks.EnumerateArray())
                    if (h.ValueKind == JsonValueKind.Object && h.TryGetProperty("lines", out var lines) && lines.ValueKind == JsonValueKind.Array)
                        foreach (var l in lines.EnumerateArray())
                            if (l.ValueKind == JsonValueKind.String && l.GetString() is { Length: > 0 } t)
                            {
                                if (t[0] == '+') add++;
                                else if (t[0] == '-') del++;
                            }
            }
        }
        AddChange(s.Changed, new ChangedFile(file, add, del, isNew, ts));
    }

    /// <summary>같은 파일을 여러 번 고쳤으면 한 줄로 합친다.</summary>
    internal static void AddChange(List<ChangedFile> list, ChangedFile c)
    {
        int i = list.FindIndex(x => x.Path.Equals(c.Path, StringComparison.OrdinalIgnoreCase));
        if (i < 0) { list.Add(c); return; }
        var old = list[i];
        list[i] = old with
        {
            Added = old.Added is null && c.Added is null ? null : (old.Added ?? 0) + (c.Added ?? 0),
            Removed = old.Removed is null && c.Removed is null ? null : (old.Removed ?? 0) + (c.Removed ?? 0),
            IsNew = old.IsNew || c.IsNew,
            Utc = c.Utc > old.Utc ? c.Utc : old.Utc,
        };
    }

    /// <summary>
    /// 계획(update_plan)을 할 일 목록에 옮긴다. 세 가지 모양: items(목록을 통째로 바꿈) · advance(하던 단계를 끝내고 다음으로) ·
    /// done/start(번호로 끝내고 시작 — 1부터). 실제 기록의 도구 답("step 2 of 4 is in progress") 513개와 대조해 맞춘 규칙이다.
    /// 최근 작업에 남길 글을 돌려준다(앞부분을 못 읽어 계획을 모르면 null).
    /// </summary>
    private static string? ApplyPlan(TranscriptState s, JsonElement input)
    {
        if (input.ValueKind != JsonValueKind.Object) return null;
        List<TodoItem> list;
        bool fresh = input.TryGetProperty("items", out var items) && items.ValueKind == JsonValueKind.Array;
        if (fresh)
        {
            list = [.. items.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Object && !string.IsNullOrWhiteSpace(Str(x, "content")))
                .Select(x => new TodoItem(ToolCatalog.Clip(Str(x, "content")!, 80), Str(x, "status") ?? "pending"))];
            if (list.Count == 0) return null;
        }
        else
        {
            if (!s.FromPlan || s.Todos is null) return null;
            list = [.. s.Todos];
            void Mark(int i, string status) { if (i >= 0 && i < list.Count) list[i] = list[i] with { Status = status }; }
            if (Bool(input, "advance"))
            {
                Mark(list.FindIndex(x => x.Status == "in_progress"), "completed");
                Mark(list.FindIndex(x => x.Status == "pending"), "in_progress");
            }
            if (input.TryGetProperty("done", out var done) && done.ValueKind == JsonValueKind.Array)
                foreach (var d in done.EnumerateArray())
                    if (d.ValueKind == JsonValueKind.Number && d.TryGetInt32(out var n)) Mark(n - 1, "completed");
            if (input.TryGetProperty("start", out var start) && start.ValueKind == JsonValueKind.Number && start.TryGetInt32(out var m)) Mark(m - 1, "in_progress");
        }
        (s.Todos, s.FromPlan, s.PlanOld) = (list, true, false);
        if (fresh) return L.T($"계획 세움: {list.Count}단계", $"Planned {list.Count} steps");
        var now = list.FindLast(x => x.Status == "in_progress");
        return now is null ? L.T("계획 갱신", "Plan updated") : L.T($"다음 단계: {now.Content}", $"Next step: {now.Content}");
    }

    private static void OnSystem(TranscriptState s, JsonElement r, DateTime ts)
    {
        if (Str(r, "subtype") == "compact_boundary")
        {
            if (ts > s.LastEventUtc) s.LastEventUtc = ts;
            s.NotePacked(r, ts);
            s.Log(ts, "📦", L.T("대화 압축", "Conversation compacted"));
        }
    }

    /// <summary>프롬프트에서 주입 태그 블록을 빼고 한 줄로 만든다. 남는 게 없으면 null.</summary>
    internal static string? CleanPrompt(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string t;
        try { t = TagBlock().Replace(raw.Length > 32768 ? raw[..32768] : raw, " "); }
        catch (RegexMatchTimeoutException) { t = raw; }
        t = Spaces().Replace(t, " ").Trim();
        return t.Length == 0 ? null : t;
    }

    /// <summary>주입 태그 블록만 빼고 줄바꿈은 그대로 둔다(대화방용). 남는 게 없으면 null.</summary>
    internal static string? CleanPromptLines(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string t;
        try { t = TagBlock().Replace(raw.Length > 32768 ? raw[..32768] : raw, " "); }
        catch (RegexMatchTimeoutException) { t = raw; }
        t = t.Trim();
        return t.Length == 0 ? null : t;
    }

    private static string? Str(JsonElement e, string name) => ToolCatalog.Str(e, name);

    private static bool Bool(JsonElement e, string name) => ToolCatalog.Bool(e, name);

    internal static DateTime? Time(JsonElement r)
    {
        var s = Str(r, "timestamp") ?? Str(r, "created_at");
        return s != null && DateTime.TryParse(s, CultureInfo.InvariantCulture,
            DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var d) ? d : null;
    }

    /// <summary>tool_result 의 content 는 문자열이거나 블록 배열이다.</summary>
    private static string? TextOf(JsonElement e, string name)
    {
        if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(name, out var v)) return null;
        if (v.ValueKind == JsonValueKind.String) return v.GetString();
        if (v.ValueKind != JsonValueKind.Array) return null;
        foreach (var b in v.EnumerateArray())
        {
            var t = Str(b, "text");
            if (t != null) return t;
        }
        return null;
    }

    private static void ApplyAntigravity(TranscriptState s, JsonElement r)
    {
        s.Seen = true;
        s.Entrypoint = "antigravity";
        var ts = Time(r) ?? s.FileWriteUtc;
        if (ts > s.LastEventUtc) s.LastEventUtc = ts;

        var type = Str(r, "type") ?? "";
        var source = Str(r, "source") ?? "";
        var status = Str(r, "status") ?? "";

        long inTok = 0, outTok = 0, cacheRead = 0;
        if (r.TryGetProperty("input_tokens", out var inEl) && inEl.TryGetInt64(out var iv)) inTok = iv;
        if (r.TryGetProperty("output_tokens", out var outEl) && outEl.TryGetInt64(out var ov)) outTok = ov;
        if (r.TryGetProperty("cache_read_tokens", out var crEl) && crEl.TryGetInt64(out var crv)) cacheRead = crv;

        if (type == "USER_INPUT" || source == "USER_EXPLICIT")
        {
            var content = Str(r, "content") ?? "";
            if (!string.IsNullOrWhiteSpace(content))
            {
                var prompt = content;
                var startTag = "<USER_REQUEST>";
                var endTag = "</USER_REQUEST>";
                var si = content.IndexOf(startTag, StringComparison.OrdinalIgnoreCase);
                if (si >= 0)
                {
                    var ei = content.IndexOf(endTag, si + startTag.Length, StringComparison.OrdinalIgnoreCase);
                    if (ei > si)
                    {
                        prompt = content.Substring(si + startTag.Length, ei - si - startTag.Length).Trim();
                    }
                }
                prompt = CleanPrompt(prompt) ?? prompt.Trim();
                s.LastPrompt = prompt;
                s.BaseActivity = Activity.Thinking;
                s.BaseIcon = "💭";
                s.BaseText = L.T("생각 중", "Thinking");
                s.BaseSinceUtc = ts;
                s.Log(ts, "📨", L.T("지시: ", "Prompt: ") + ToolCatalog.Clip(prompt, 60));
                s.Today.AddAntigravity("USER_INPUT", ts, null, 0, 0, 0);
            }
            return;
        }

        if (type == "PLANNER_RESPONSE" || source == "MODEL")
        {
            string? firstToolName = null;
            if (r.TryGetProperty("tool_calls", out var toolCalls) && toolCalls.ValueKind == JsonValueKind.Array && toolCalls.GetArrayLength() > 0)
            {
                foreach (var tc in toolCalls.EnumerateArray())
                {
                    var name = Str(tc, "name") ?? "tool";
                    firstToolName ??= name;
                    string toolDesc = name;
                    Activity act = Activity.Working;
                    string icon = "✨";

                    if (tc.TryGetProperty("args", out var args) && args.ValueKind == JsonValueKind.Object)
                    {
                        if (name == "run_command")
                        {
                            act = Activity.Running;
                            icon = "⌨️";
                            toolDesc = Str(args, "toolSummary") ?? Str(args, "CommandLine") ?? L.T("명령 실행", "Running command");
                        }
                        else if (name is "write_file" or "edit_file")
                        {
                            act = Activity.Writing;
                            icon = "✏️";
                            var p = Str(args, "Path") ?? "";
                            toolDesc = (!string.IsNullOrWhiteSpace(p) ? System.IO.Path.GetFileName(p) + " " : "") + L.T("작성 중", "Writing");
                        }
                        else if (name == "read_file")
                        {
                            act = Activity.Reading;
                            icon = "📄";
                            var p = Str(args, "Path") ?? "";
                            toolDesc = (!string.IsNullOrWhiteSpace(p) ? System.IO.Path.GetFileName(p) + " " : "") + L.T("읽는 중", "Reading");
                        }
                        else if (name == "search_web")
                        {
                            act = Activity.Browsing;
                            icon = "🌐";
                            toolDesc = Str(args, "query") ?? L.T("웹 검색", "Web search");
                        }
                        else
                        {
                            act = Activity.Working;
                            icon = "✨";
                            toolDesc = L.T("도구 실행: ", "Tool: ") + name;
                        }
                    }

                    s.BaseActivity = act;
                    s.BaseIcon = icon;
                    s.BaseText = toolDesc;
                    s.BaseSinceUtc = ts;
                    s.Log(ts, icon, ToolCatalog.Clip(toolDesc, 60));
                }
            }
            else
            {
                if (r.TryGetProperty("thinking", out var thinking) && thinking.ValueKind == JsonValueKind.String)
                {
                    s.LastThinking = ToolCatalog.Clip(thinking.GetString(), 200);
                    s.BaseActivity = Activity.Thinking;
                    s.BaseIcon = "💡";
                    s.BaseText = L.T("생각 중", "Thinking");
                    s.BaseSinceUtc = ts;
                }

                if (status == "DONE")
                {
                    s.BaseActivity = Activity.Idle;
                    s.BaseIcon = "✨";
                    s.BaseText = L.T("답변 완료", "Response complete");
                    s.BaseSinceUtc = ts;

                    var content = Str(r, "content");
                    if (!string.IsNullOrWhiteSpace(content))
                    {
                        s.LastReply = ToolCatalog.Clip(content, 300);
                    }
                    s.Log(ts, "✅", L.T("답변 완료", "Response complete"));
                }
            }

            s.Today.AddAntigravity("PLANNER_RESPONSE", ts, firstToolName, inTok, outTok, cacheRead);
        }
    }
}
