using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>지시 하나에 걸린 시간(쉰 시간은 뺀다).</summary>
public class JobTimeTests
{
    private static readonly DateTime Start = new(2026, 12, 25, 1, 0, 0, DateTimeKind.Utc);
    private static string At(double min) => Start.AddMinutes(min).ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
    private static string User(double min, string text) => JsonSerializer.Serialize(new { type = "user", timestamp = At(min), message = new { role = "user", content = text } });
    private static string Say(double min, string stop = "end_turn") => JsonSerializer.Serialize(new { type = "assistant", timestamp = At(min), message = new { id = "a" + min, stop_reason = stop, content = new object[] { new { type = "text", text = "네" } } } });
    private static string Tool(double min) => JsonSerializer.Serialize(new { type = "assistant", timestamp = At(min), message = new { id = "t" + min, stop_reason = "tool_use", content = new object[] { new { type = "tool_use", id = "t1", name = "Bash", input = new { command = "npm test" } } } } });
    private static string Launched(double min) => JsonSerializer.Serialize(new { type = "user", timestamp = At(min), message = new { role = "user", content = new object[] { new { type = "tool_result", tool_use_id = "t1", content = "ok" } } }, toolUseResult = new { backgroundTaskId = "bg1" } });
    private const string Notice = "<task-notification><task-id>bg1</task-id><status>completed</status></task-notification>";

    /// <summary>마지막 줄까지 읽고 1분 뒤에 본 걸린 시간(분). 마치지 않았으면 마지막 줄까지.</summary>
    private static double? Minutes(params string[] lines)
    {
        var s = new TranscriptState("j.jsonl", "job-1", null);
        foreach (var l in lines) TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(l));
        var e = JsonDocument.Parse(SnapshotBuilder.Build([s], s.LastEventUtc.AddMinutes(1), TimeSpan.FromDays(3))).RootElement.GetProperty("sessions")[0];
        if (!e.TryGetProperty("job", out var job)) return null;
        long end = e.TryGetProperty("done", out var d) ? d.GetInt64() : new DateTimeOffset(s.LastEventUtc).ToUnixTimeMilliseconds();
        return (end - job.GetInt64()) / 60000.0;
    }

    [Fact]
    public void FromInstructionToAnswer_AndTheNextOneStartsOver()
    {
        Assert.Equal(12, Minutes(User(0, "고쳐줘"), Say(5, "tool_use"), Say(12)));
        Assert.Equal(3, Minutes(User(0, "고쳐줘"), Say(12), User(100, "이것도"), Say(103)));
        Assert.Null(Minutes(Say(0)));   // 지시를 못 본 기록
    }

    [Fact]
    public void RestingIsNotCounted()
    {
        Assert.Equal(6, Minutes(User(0, "고쳐줘"), Say(5), User(20, "<system-reminder>알림</system-reminder>"), Say(21)));   // 답하고 15분 쉬다 알림에 깨어남
        Assert.Equal(7, Minutes(User(0, "고쳐줘"), Say(5, "tool_use"), Say(500, "tool_use"), Say(502)));                   // 8시간 조용했음
    }

    [Fact]
    public void WaitingForBackgroundWork_IsCounted() =>
        Assert.Equal(10, Minutes(User(0, "시험 돌려줘"), Tool(1), Launched(1), Say(2), User(9, Notice), Say(10)));
}
