using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>다른 세션이 끝났다는 소식에 깨어나 답만 한 것은 새로 마친 일(결재 대기)이 아니다.</summary>
public class SessionNewsTests
{
    private const string News = "<system-reminder>\nThe session \"시험\" you started (local_1) finished a turn. Its Claude Code session is d6. It reported: \"끝났습니다.\"\n</system-reminder>\n<side-sessions-event>Notes from sessions you started.</side-sessions-event>";

    private static string At(int min, int sec = 0) => $"2026-12-25T01:{min:00}:{sec:00}Z";
    private static long Ms(int min) => new DateTimeOffset(2026, 12, 25, 1, min, 0, TimeSpan.Zero).ToUnixTimeMilliseconds();
    private static void Apply(TranscriptState s, object line) => TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(JsonSerializer.Serialize(line)));
    private static void User(TranscriptState s, int min, string text) => Apply(s, new { type = "user", timestamp = At(min, 30), message = new { role = "user", content = text } });
    private static void Say(TranscriptState s, int min, string text) => Apply(s, new { type = "assistant", timestamp = At(min), message = new { id = "m" + min, stop_reason = "end_turn", content = new object[] { new { type = "text", text } } } });
    private static void Tool(TranscriptState s, int min, string name, object input)
    {
        Apply(s, new { type = "assistant", timestamp = At(min, 40), message = new { id = "t" + min, stop_reason = "tool_use", content = new object[] { new { type = "tool_use", id = "u" + min, name, input } } } });
        Apply(s, new { type = "user", timestamp = At(min, 41), message = new { role = "user", content = new object[] { new { type = "tool_result", tool_use_id = "u" + min, content = "ok" } } } });
    }
    private static JsonElement See(TranscriptState s) =>
        JsonDocument.Parse(SnapshotBuilder.Build([s], new DateTime(2026, 12, 25, 1, 50, 0, DateTimeKind.Utc), TimeSpan.FromHours(12))).RootElement.GetProperty("sessions")[0];
    private static long? Done(TranscriptState s) => See(s).TryGetProperty("done", out var d) && d.ValueKind == JsonValueKind.Number ? d.GetInt64() : null;

    /// <summary>1시 0분에 시켜 5분에 마친 직원.</summary>
    private static TranscriptState Finished(string said = "다 됐습니다.")
    {
        var s = new TranscriptState("a.jsonl", "news-1", null);
        User(s, 0, "봐 줘");
        Say(s, 5, said);
        return s;
    }

    [Fact]
    public void News_OnlyAnswered_KeepsTheEarlierFinish()
    {
        var s = Finished();
        var job = See(s).GetProperty("job").GetInt64();
        User(s, 10, News);
        Tool(s, 10, "PowerShell", new { command = "git log -3 --format=%s; Get-Item a.exe" });   // 읽고 확인만
        Assert.Null(Done(s));   // 답하는 동안은 일하는 모습
        Say(s, 11, "그쪽 세션이 끝났습니다. 지금 하실 일은 없습니다.");
        User(s, 20, News);
        Say(s, 21, "나머지도 끝났습니다.");
        Assert.Equal(Ms(5), Done(s));
        Assert.Equal(job, See(s).GetProperty("job").GetInt64());   // 걸린 시간도 그대로
        Assert.Equal("다 됐습니다.", See(s).GetProperty("recap").GetString());   // 결재함에는 그때 한 일이
        Assert.Equal("나머지도 끝났습니다.", See(s).GetProperty("reply").GetString());

        User(s, 30, "이것도 해 줘");
        Say(s, 31, "했습니다.");
        Assert.Equal(Ms(31), Done(s));
    }

    [Fact]
    public void News_KeepsAnUnansweredQuestion_WithoutOneClickAnswers()
    {
        var s = Finished("고쳤습니다. 커밋할까요?");
        User(s, 10, News);
        Say(s, 11, "그쪽 세션이 끝났습니다.");
        Assert.Equal("고쳤습니다. 커밋할까요?", See(s).GetProperty("ask").GetString());
        Assert.False(See(s).TryGetProperty("answers", out var a) && a.ValueKind == JsonValueKind.Array);   // 그 뒤로 다른 말을 했으니 "네"만으로는 뜻이 흐리다
        Assert.Equal(Ms(5), Done(s));
    }

    [Theory]
    [InlineData("Edit", """{"file_path":"a.cs"}""")]
    [InlineData("Bash", """{"command":"cd x && git -C a commit -F m.txt"}""")]
    [InlineData("Agent", """{"prompt":"x"}""")]
    [InlineData("mcp__ccd_session__start_session", """{"title":"x"}""")]
    public void News_ThatLedToRealWork_IsANewFinish(string tool, string input)
    {
        var s = Finished();
        User(s, 10, News);
        Tool(s, 10, tool, JsonDocument.Parse(input).RootElement);
        Say(s, 11, "이어서 마쳤습니다.");
        Assert.Equal(Ms(11), Done(s));
    }

    [Fact]
    public void News_ThatLedToAQuestion_IsANewFinish()
    {
        var s = Finished();
        User(s, 10, News);
        Say(s, 11, "그쪽이 끝났습니다. 합칠까요?");
        Assert.Equal(Ms(11), Done(s));
        Assert.Equal("그쪽이 끝났습니다. 합칠까요?", See(s).GetProperty("ask").GetString());
    }

    [Fact]
    public void BackgroundJobOfMyOwnTask_IsStillANewFinish()
    {
        var s = Finished();
        User(s, 10, News);
        Say(s, 11, "그쪽 세션이 끝났습니다.");
        User(s, 12, "<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>");
        Say(s, 13, "시험이 끝났습니다.");
        Assert.Equal(Ms(13), Done(s));
    }

    [Fact]
    public void News_AtTheStartOfWhatWeRead_IsNotAFinish()
    {
        var s = new TranscriptState("a.jsonl", "news-2", null);   // 긴 기록의 뒷부분만 읽었을 때
        User(s, 10, News);
        Say(s, 11, "그쪽 세션이 끝났습니다.");
        Assert.Null(Done(s));
    }
}
