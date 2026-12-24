using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>마지막 답은 끝까지 보인다 — 질문과 남은 일은 끝에 적힌다.</summary>
public class ReplyTests
{
    private static JsonElement See(string answer)
    {
        var s = new TranscriptState("r.jsonl", "r-1", null);
        TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new { type = "assistant", sessionId = "r-1", timestamp = DateTime.UtcNow.ToString("O"),
            message = new { id = "m", stop_reason = "end_turn", content = new[] { new { type = "text", text = answer } } } })));
        return JsonDocument.Parse(SnapshotBuilder.Build([s], DateTime.UtcNow, TimeSpan.FromDays(1))).RootElement.GetProperty("sessions")[0];
    }

    [Fact]
    public void LongAnswer_KeepsItsEnd()
    {
        var answer = "**바뀐 것**\n" + string.Concat(Enumerable.Repeat("- 고친 내용을 길게 적습니다.\n", 220)) + "\n이대로 올릴까요?";
        Assert.InRange(answer.Length, 3800, SnapshotBuilder.ReplyMax);
        Assert.Equal(answer, See(answer).GetProperty("reply").GetString());
        Assert.EndsWith("…", See(answer + new string('가', 3000)).GetProperty("reply").GetString());
    }

    [Fact]
    public void WorkHistoryLine_HasNoMarkdownMarks()
    {
        var last = See("**다 고쳤습니다.** `a.cs` 하나입니다.").GetProperty("recent").EnumerateArray().Select(x => x.GetProperty("text").GetString()!).First(x => x.Contains("다 고쳤습니다"));
        Assert.Contains("다 고쳤습니다. a.cs 하나입니다.", last);
    }
}
