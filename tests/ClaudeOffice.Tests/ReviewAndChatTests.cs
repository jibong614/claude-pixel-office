using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>결재 대기(일을 마친 시각)·진행 단계·대화방 기록 읽기.</summary>
public class ReviewAndChatTests
{
    private static string User(string text, string at) =>
        JsonSerializer.Serialize(new { type = "user", timestamp = at, message = new { role = "user", content = text } });

    private static string Tool(string name, string at) =>
        JsonSerializer.Serialize(new { type = "assistant", timestamp = at, message = new { id = "t" + at, stop_reason = "tool_use", content = new object[] { new { type = "tool_use", id = "u" + at, name, input = new { } } } } });

    private static string Say(string text, string at, string stop = "end_turn") =>
        JsonSerializer.Serialize(new { type = "assistant", timestamp = at, message = new { id = "m" + at, stop_reason = stop, content = new object[] { new { type = "text", text } } } });

    private static void Apply(TranscriptState s, string line) => TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(line));

    private static JsonElement Employee(TranscriptState s, DateTime now) =>
        JsonDocument.Parse(SnapshotBuilder.Build([s], now, TimeSpan.FromHours(12))).RootElement.GetProperty("sessions")[0];

    [Fact]
    public void Stage_FollowsWork_AndDoneIsClearedByNextInstruction()
    {
        var s = new TranscriptState("a.jsonl", "review-1", null);
        Apply(s, User("버그 고쳐 줘", "2026-12-25T01:00:00Z"));
        Assert.Equal(1, s.Stage);
        Apply(s, Tool("Read", "2026-12-25T01:00:01Z"));
        Assert.Equal(1, s.Stage);
        Apply(s, Tool("Edit", "2026-12-25T01:00:02Z"));
        Apply(s, Tool("Read", "2026-12-25T01:00:03Z"));
        Assert.Equal(2, s.Stage);   // 한번 고치기 시작했으면 다시 읽어도 되돌아가지 않는다
        Assert.Equal(default, s.DoneUtc);

        Apply(s, Say("다 고쳤어요", "2026-12-25T01:00:04Z"));
        var e = Employee(s, new DateTime(2026, 12, 25, 1, 1, 0, DateTimeKind.Utc));
        Assert.Equal(3, e.GetProperty("stage").GetInt32());
        Assert.Equal(new DateTimeOffset(2026, 12, 25, 1, 0, 4, TimeSpan.Zero).ToUnixTimeMilliseconds(), e.GetProperty("done").GetInt64());

        Apply(s, User("고마워, 이것도 해 줘", "2026-12-25T01:02:00Z"));
        e = Employee(s, new DateTime(2026, 12, 25, 1, 2, 1, DateTimeKind.Utc));
        Assert.False(e.TryGetProperty("done", out _));
        Assert.Equal(1, e.GetProperty("stage").GetInt32());
    }

    private static void Edit(TranscriptState s, string tool, string path, string at, string? result, bool error = false)
    {
        Apply(s, JsonSerializer.Serialize(new { type = "assistant", timestamp = at, message = new { id = "e" + at, stop_reason = "tool_use", content = new object[] { new { type = "tool_use", id = "f" + at, name = tool, input = new { file_path = path } } } } }));
        var line = JsonSerializer.Serialize(new { type = "user", timestamp = at, message = new { role = "user", content = new object[] { new { type = "tool_result", tool_use_id = "f" + at, is_error = error, content = "x" } } } });
        Apply(s, result is null ? line : line[..^1] + ",\"toolUseResult\":" + result + "}");
    }

    private const string Patch = """{"structuredPatch":[{"lines":[" a","+b","+c","-d"]},{"lines":["+e"]}]}""";

    [Fact]
    public void ChangedFiles_AreCountedPerInstruction()
    {
        var s = new TranscriptState("a.jsonl", "files-1", null);
        Apply(s, User("고쳐 줘", "2026-12-25T01:00:00Z"));
        Edit(s, "Edit", "C:/p/src/A.cs", "2026-12-25T01:00:01Z", Patch);
        Edit(s, "Edit", @"C:\p\src\a.cs", "2026-12-25T01:00:02Z", Patch);          // 같은 파일은 한 줄로
        Edit(s, "Write", @"C:\p\B.cs", "2026-12-25T01:00:03Z", """{"type":"create","content":"1\n2\n3\n","structuredPatch":[]}""");
        Edit(s, "Edit", @"C:\p\C.cs", "2026-12-25T01:00:04Z", null, error: true);   // 실패한 것은 안 센다
        Edit(s, "Read", @"C:\p\D.cs", "2026-12-25T01:00:05Z", null);
        Edit(s, "Write", @"C:\Users\me\Local\Temp\x.py", "2026-12-25T01:00:06Z", Patch);

        var now = new DateTime(2026, 12, 25, 1, 1, 0, DateTimeKind.Utc);
        var c = Employee(s, now).GetProperty("changes");
        Assert.Equal((2, 9, 2), (c.GetProperty("count").GetInt32(), c.GetProperty("add").GetInt32(), c.GetProperty("del").GetInt32()));
        Assert.Equal(@"C:\p\src\A.cs", c.GetProperty("files")[0].GetProperty("path").GetString());
        Assert.True(c.GetProperty("files")[1].GetProperty("new").GetBoolean());

        Apply(s, Say("끝", "2026-12-25T01:00:07Z"));
        Assert.True(Employee(s, now).TryGetProperty("changes", out _));   // 마친 뒤 확인할 때 봐야 한다
        Apply(s, User("다음", "2026-12-25T01:00:08Z"));
        Assert.False(Employee(s, now).TryGetProperty("changes", out _));
    }

    [Fact]
    public void ChangedFiles_IncludeInternsOfThisInstruction_WithoutInventedCounts()
    {
        var s = new TranscriptState("a.jsonl", "files-2", null);
        var intern = new TranscriptState("i.jsonl", "i1", "files-2");
        Edit(intern, "Edit", @"C:\p\Old.cs", "2026-12-25T00:50:00Z", null);   // 지난 지시 때 고친 것
        Apply(s, User("해 줘", "2026-12-25T01:00:00Z"));
        Edit(intern, "Edit", @"C:\p\New.cs", "2026-12-25T01:00:10Z", null);
        var snap = SnapshotBuilder.Build([s, intern], new DateTime(2026, 12, 25, 1, 1, 0, DateTimeKind.Utc), TimeSpan.FromHours(12));
        var c = JsonDocument.Parse(snap).RootElement.GetProperty("sessions")[0].GetProperty("changes");
        var f = Assert.Single(c.GetProperty("files").EnumerateArray());
        Assert.Equal(@"C:\p\New.cs", f.GetProperty("path").GetString());
        Assert.False(f.TryGetProperty("add", out _));
    }

    private static string Ended(string id, string at) =>
        JsonSerializer.Serialize(new { type = "queue-operation", operation = "enqueue", timestamp = at, content = $"<task-notification>\n<task-id>{id}</task-id>\n<status>completed</status>\n</task-notification>" });

    [Fact]
    public void BackgroundCommand_IsNotFinishedUntilItEnds()
    {
        var s = new TranscriptState("a.jsonl", "back-1", null);
        DateTime At(int min, int sec) => new(2026, 12, 25, 1, min, sec, DateTimeKind.Utc);
        Apply(s, User("시험해 줘", "2026-12-25T01:00:00Z"));
        Edit(s, "Bash", "x", "2026-12-25T01:00:05Z", """{"backgroundTaskId":"b1","stdout":""}""");
        Apply(s, Say("돌려 놨어요", "2026-12-25T01:00:10Z"));
        var e = Employee(s, At(2, 0));
        Assert.Equal(("working", 1, 2), (e.GetProperty("act").GetString(), e.GetProperty("back").GetInt32(), e.GetProperty("stage").GetInt32()));
        Assert.False(e.TryGetProperty("done", out _));

        Apply(s, Ended("b1", "2026-12-25T01:03:00Z"));
        Assert.False(Employee(s, At(3, 30)).TryGetProperty("done", out _));   // 곧 깨어나 결과를 본다
        Assert.True(Employee(s, At(4, 31)).TryGetProperty("done", out _));    // 깨어나지 않으면 마친 것
        Apply(s, Say("다 통과했어요", "2026-12-25T01:03:40Z"));
        e = Employee(s, At(3, 41));
        Assert.Equal("idle", e.GetProperty("act").GetString());
        Assert.True(e.TryGetProperty("done", out _));
    }

    [Fact]
    public void BackgroundServer_IsNotWaitedForever()
    {
        var old = new TranscriptState("a.jsonl", "back-2", null);
        Edit(old, "Bash", "x", "2026-12-25T01:00:00Z", """{"backgroundTaskId":"srv"}""");
        Apply(old, Say("켰어요", "2026-12-25T01:00:10Z"));
        Assert.True(Employee(old, new DateTime(2026, 12, 25, 1, 9, 0, DateTimeKind.Utc)).TryGetProperty("back", out _));
        Assert.True(Employee(old, new DateTime(2026, 12, 25, 1, 10, 1, DateTimeKind.Utc)).TryGetProperty("done", out _));

        var busy = new TranscriptState("b.jsonl", "back-3", null);
        Edit(busy, "Bash", "x", "2026-12-25T01:00:00Z", """{"backgroundTaskId":"srv"}""");
        for (int i = 1; i <= 10; i++) Edit(busy, "Read", "y", $"2026-12-25T01:00:{i:00}Z", null);
        Apply(busy, Say("고쳤어요", "2026-12-25T01:01:00Z"));
        Assert.True(Employee(busy, new DateTime(2026, 12, 25, 1, 1, 1, DateTimeKind.Utc)).TryGetProperty("done", out _));
    }

    [Fact]
    public void BackgroundIntern_IsWaitedWhileItKeepsWorking()
    {
        var s = new TranscriptState("a.jsonl", "back-4", null);
        Edit(s, "Agent", "x", "2026-12-25T01:00:00Z", """{"isAsync":true,"agentId":"i9","status":"async_launched"}""");
        Apply(s, Say("맡겼어요", "2026-12-25T01:00:10Z"));
        var intern = new TranscriptState("i.jsonl", "i9", "back-4");
        Apply(intern, Tool("Read", "2026-12-25T01:20:00Z"));
        JsonElement See(int min) => JsonDocument.Parse(SnapshotBuilder.Build([s, intern], new DateTime(2026, 12, 25, 1, min, 0, DateTimeKind.Utc), TimeSpan.FromHours(12))).RootElement.GetProperty("sessions")[0];
        Assert.Equal(1, See(25).GetProperty("back").GetInt32());
        Assert.True(See(31).TryGetProperty("done", out _));   // 소식이 끊긴 인턴은 기다리지 않는다
    }

    [Theory]
    [InlineData("다 봤어요.\n\n1번을 지금 **고칠까요?**", "1번을 지금 고칠까요?")]
    [InlineData("커밋만 남았습니다. 커밋할까요?", "커밋만 남았습니다. 커밋할까요?")]
    [InlineData("- 어느 안으로 갈지 정해 주세요.", "어느 안으로 갈지 정해 주세요.")]
    [InlineData("Which one should I use?", "Which one should I use?")]
    [InlineData("고칠까요?\n고쳤어요.", null)]
    [InlineData("이 네 줄도 고칠까요? 다른 변경은 건드리지 않습니다.", "이 네 줄도 고칠까요? 다른 변경은 건드리지 않습니다.")]
    [InlineData("창이 \"계속할까요?\" 라고 물으면 예를 누르면 됩니다.", null)]
    [InlineData("필요하면 알려 주세요.", null)]
    [InlineData("다 고쳤어요.", null)]
    [InlineData("| 이거 할까요? |", null)]
    public void Ask_IsTheClosingQuestionOnly(string text, string? ask) => Assert.Equal(ask, TranscriptParser.AskOf(text));

    [Theory]
    [InlineData("다 봤어요.\n\n어느 쪽으로 할지 정해 주세요. 1번이면 따로 할 일은 없습니다.", "어느 쪽으로 할지 정해 주세요. 1번이면 따로 할 일은 없습니다.")]
    [InlineData("그렇다면 시간을 얼마로 할지 알려 주세요.", "그렇다면 시간을 얼마로 할지 알려 주세요.")]
    [InlineData("표기가 예전 판입니다. 고칠지 말씀해 주세요.", "표기가 예전 판입니다. 고칠지 말씀해 주세요.")]
    [InlineData("버전을 올릴까요? 지금은 1.0.0입니다. 이제 창에 나옵니다. 구분하기 쉽습니다. 다시 빌드해야 합니다.", "버전을 올릴까요? 지금은 1.0.0입니다. 이제 창에 나옵니다. 구분하기 쉽습니다. 다시 빌드해야 합니다.")]
    [InlineData("다 봤어요.\n\n어떻게 할까요?\n\n1. 지금 고치기\n   - 5분이면 됩니다\n2. 나중에 고치기", "어떻게 할까요?")]
    [InlineData("정하실 것:\n1. 버전을 올릴지 정해 주세요.\n2. 화면은 아직 못 봤어요.", "버전을 올릴지 정해 주세요.")]
    [InlineData("어느 쪽으로 할까요?\n\n| 안 | 걸리는 일 |\n|---|---|\n| 하나 | 적음 |", "어느 쪽으로 할까요?")]
    [InlineData("**정리할 것:** 시험 자료가 남았습니다. 지워도 될까요?\n\n나머지는 다 끝났습니다.", "정리할 것: 시험 자료가 남았습니다. 지워도 될까요?")]
    [InlineData("Two ways to fix it. Let me know which you prefer.", "Two ways to fix it. Let me know which you prefer.")]
    public void Ask_IsNotMissed(string text, string ask) => Assert.Equal(ask, TranscriptParser.AskOf(text));

    [Theory]
    [InlineData("안녕하세요! 어떤 일부터 도와드릴까요?")]
    [InlineData("무엇을 도와드릴까요?")]
    [InlineData("All done. Anything else?")]
    [InlineData("Hello! What can I help you with today?")]
    [InlineData("Let me know if you need anything.")]
    [InlineData("필요하면 말씀해 주세요.")]
    [InlineData("공개하려면 \"올려줘\"라고 말씀해 주세요.")]
    [InlineData("왜 그랬을까요? 까닭은 이렇습니다.\n\n고친 것:\n- 하나\n- 둘")]
    [InlineData("```\n지울까요?\n\n```\n다 됐습니다.")]
    [InlineData("고친 것\n- \"이름을 바꿀까요?\"라고 묻던 창을 없앴어요\n- 저절로 바뀝니다")]
    public void Greetings_AndPlainEndings_AreNotAsks(string text) => Assert.Null(TranscriptParser.AskOf(text));

    [Fact]
    public void Ask_IsSentWithDone_AndClearedByNextInstruction()
    {
        var s = new TranscriptState("a.jsonl", "ask-1", null);
        Apply(s, User("봐 줘", "2026-12-25T01:00:00Z"));
        Apply(s, Say("원인을 찾았어요. 고칠까요?", "2026-12-25T01:00:05Z"));
        var now = new DateTime(2026, 12, 25, 1, 1, 0, DateTimeKind.Utc);
        Apply(s, """{"type":"assistant","timestamp":"2026-12-25T01:00:06Z","message":{"id":"m2","stop_reason":"end_turn","content":[{"type":"thinking","thinking":""}]}}""");   // 같은 답의 나머지 줄
        Assert.Equal("원인을 찾았어요. 고칠까요?", Employee(s, now).GetProperty("ask").GetString());
        Apply(s, User("응", "2026-12-25T01:00:30Z"));
        Assert.False(Employee(s, now).TryGetProperty("ask", out _));
        Apply(s, Say("고쳤어요.", "2026-12-25T01:00:40Z"));
        Assert.False(Employee(s, now).TryGetProperty("ask", out _));
    }

    private static string Plan(string input, string at) =>
        """{"type":"assistant","timestamp":"AT","message":{"id":"pAT","stop_reason":"tool_use","content":[{"type":"tool_use","id":"qAT","name":"mcp__ccd_turn__update_plan","input":IN}]}}"""
            .Replace("AT", at).Replace("IN", input);

    private static string Steps(TranscriptState s) =>
        Employee(s, s.LastEventUtc.AddSeconds(1)).TryGetProperty("todos", out var t) && t.ValueKind == JsonValueKind.Array
            ? string.Join(" ", t.EnumerateArray().Select(x => x.GetProperty("content").GetString() + x.GetProperty("status").GetString()![0])) : "-";

    [Fact]
    public void Plan_IsTheTodoList_AndBelongsToOneInstruction()
    {
        var s = new TranscriptState("a.jsonl", "plan-1", null);
        Apply(s, User("해 줘", "2026-12-25T01:00:00Z"));
        Apply(s, Plan("""{"advance":true}""", "2026-12-25T01:00:01Z"));   // 앞부분을 못 읽었으면 지어내지 않는다
        Assert.Equal("-", Steps(s));

        Apply(s, Plan("""{"items":[{"content":"가","status":"in_progress"},{"content":"나","status":"pending"},{"content":"다","status":"pending"},{"content":"라","status":"pending"}],"scope":"first_task"}""", "2026-12-25T01:00:02Z"));
        Assert.Equal("가i 나p 다p 라p", Steps(s));
        Assert.Equal(1, s.Stage);
        Apply(s, Plan("""{"advance":true}""", "2026-12-25T01:00:03Z"));
        Assert.Equal("가c 나i 다p 라p", Steps(s));
        Assert.Contains(s.Recent, x => x.Text.EndsWith("나"));
        Apply(s, Plan("""{"done":[2,9],"start":4}""", "2026-12-25T01:00:04Z"));   // 번호는 1부터, 없는 번호는 넘긴다
        Assert.Equal("가c 나c 다p 라i", Steps(s));

        Apply(s, User("하나 더", "2026-12-25T01:00:05Z"));
        Assert.Equal("-", Steps(s));                       // 새 지시를 받으면 지난 계획은 내린다
        Apply(s, Plan("""{"done":[3]}""", "2026-12-25T01:00:06Z"));
        Assert.Equal("가c 나c 다c 라i", Steps(s));   // 이어서 갱신하면 다시 보인다

        Apply(s, Say("끝", "2026-12-25T01:00:07Z"));
        Assert.Equal("가c 나c 다c 라c", Steps(s));   // 마지막 단계는 답을 마치면 끝난 것
    }

    [Fact]
    public void Plan_WithStepsLeft_IsNotMarkedFinished()
    {
        var s = new TranscriptState("a.jsonl", "plan-2", null);
        Apply(s, User("해 줘", "2026-12-25T01:00:00Z"));
        Apply(s, Plan("""{"items":[{"content":"가","status":"in_progress"},{"content":"나","status":"pending"}]}""", "2026-12-25T01:00:01Z"));
        Apply(s, Say("여기까지", "2026-12-25T01:00:02Z"));
        Assert.Equal("가i 나p", Steps(s));
    }

    [Fact]
    public void Interrupted_OrClosedSession_IsNotWaitingForReview()
    {
        var s = new TranscriptState("a.jsonl", "review-2", null);
        Apply(s, User("해 줘", "2026-12-25T01:00:00Z"));
        Apply(s, User("[Request interrupted by user]", "2026-12-25T01:00:05Z"));
        Assert.Equal(default, s.DoneUtc);

        Apply(s, User("다시", "2026-12-25T01:01:00Z"));
        Apply(s, Say("끝", "2026-12-25T01:01:05Z"));
        s.EndedUtc = new DateTime(2026, 12, 25, 1, 2, 0, DateTimeKind.Utc);
        Assert.False(Employee(s, new DateTime(2026, 12, 25, 1, 3, 0, DateTimeKind.Utc)).TryGetProperty("done", out _));
    }

    private static ChatLog ReadChat(IEnumerable<string> lines, long tail = ChatHistory.TailBytes, int max = ChatHistory.MaxItems)
    {
        var path = Path.GetTempFileName();
        try
        {
            File.WriteAllText(path, string.Join("\n", lines) + "\n", new UTF8Encoding(false));
            return ChatHistory.Read(path, tail, max);
        }
        finally { File.Delete(path); }
    }

    [Fact]
    public void Chat_KeepsOrderAndLineBreaks_CountsTools_AndSkipsInjectedText()
    {
        var log = ReadChat([
            "{\"type\":\"custom-title\",\"customTitle\":\"x\"}",
            User("첫 줄\n둘째 줄<system-reminder>숨길 말</system-reminder>", "2026-12-25T01:00:00Z"),
            JsonSerializer.Serialize(new { type = "user", isMeta = true, message = new { content = "스킬 본문" } }),
            Say("볼게요", "2026-12-25T01:00:01Z", "tool_use"),
            Tool("Read", "2026-12-25T01:00:02Z"),
            Tool("Edit", "2026-12-25T01:00:03Z"),
            Say("키는 sk-ant-api03-abcdef1234567890abcdef1234567890 예요", "2026-12-25T01:00:04Z"),
            "{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"te",   // 쓰다 만 줄
        ]);
        Assert.False(log.Cut);
        Assert.Equal(["me", "ai", "work", "ai"], log.Items.Select(i => i.Who));
        Assert.Equal("첫 줄\n둘째 줄", log.Items[0].Text);
        Assert.Equal("2", log.Items[2].Text);
        Assert.DoesNotContain("abcdef1234567890", log.Items[3].Text);
    }

    [Fact]
    public void Chat_ReadsOnlyTheTailOfBigFiles()
    {
        var lines = Enumerable.Range(0, 400).Select(i => User($"지시 {i}", "2026-12-25T01:00:00Z")).ToList();
        var byBytes = ReadChat(lines, tail: 2000);
        Assert.True(byBytes.Cut);
        Assert.InRange(byBytes.Items.Count, 5, 40);
        Assert.Equal("지시 399", byBytes.Items[^1].Text);

        var byCount = ReadChat(lines, max: 50);
        Assert.True(byCount.Cut);
        Assert.Equal("지시 350", byCount.Items[0].Text);
    }
}
