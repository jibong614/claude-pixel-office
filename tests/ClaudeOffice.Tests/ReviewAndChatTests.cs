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
