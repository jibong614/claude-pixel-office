using System.IO;
using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>대화 압축을 읽어 대화 길이와 "언제 얼마나 줄었는지"에 반영한다.</summary>
public class PackedTests
{
    private static readonly DateTime Start = DateTime.UtcNow.AddMinutes(-60);
    private static string At(double min) => Start.AddMinutes(min).ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
    private static string Say(double min, long tokens, string sid = "p-1") => JsonSerializer.Serialize(new { type = "assistant", sessionId = sid, timestamp = At(min), message = new { id = "a" + min, model = "claude-opus-5-6", stop_reason = "end_turn", content = new[] { new { type = "text", text = "네" } }, usage = new { input_tokens = tokens, output_tokens = 5 } } });
    private static string User(double min, string sid = "p-1") => JsonSerializer.Serialize(new { type = "user", sessionId = sid, timestamp = At(min), message = new { role = "user", content = "고쳐줘" } });
    private static string Pack(double min, string trigger = "auto", long to = 48800, string sid = "p-1") => JsonSerializer.Serialize(new { type = "system", subtype = "compact_boundary", sessionId = sid, timestamp = At(min), compactMetadata = new { trigger, preTokens = 367600, postTokens = to } });

    private static JsonElement See(TranscriptState s) =>
        JsonDocument.Parse(SnapshotBuilder.Build([s], Start.AddMinutes(30), TimeSpan.FromDays(3))).RootElement.GetProperty("sessions")[0];

    private static JsonElement Read(params string[] lines)
    {
        var s = new TranscriptState("p.jsonl", "p-1", null);
        foreach (var l in lines) TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(l));
        return See(s);
    }

    [Fact]
    public void ShowsTheShorterLength_AndWhenItHappened()
    {
        var e = Read(User(0), Say(1, 366000), Pack(2));
        Assert.Equal(48800, e.GetProperty("ctx").GetInt64());
        var p = e.GetProperty("packed");
        Assert.True(p.GetProperty("auto").GetBoolean());
        Assert.Equal((367600, 48800), (p.GetProperty("from").GetInt64(), p.GetProperty("to").GetInt64()));
        Assert.Equal(new DateTimeOffset(DateTime.Parse(At(2)).ToUniversalTime()).ToUnixTimeMilliseconds(), p.GetProperty("at").GetInt64());

        e = Read(User(0), Say(1, 366000), Pack(2, "manual"), Say(3, 71000));   // 다음 답이 오면 그 답의 길이
        Assert.Equal(71000, e.GetProperty("ctx").GetInt64());
        Assert.False(e.GetProperty("packed").GetProperty("auto").GetBoolean());
    }

    [Fact]
    public void WithoutNumbers_NothingChanges()
    {
        var e = Read(User(0), Say(1, 366000), Pack(2, to: 0));
        Assert.Equal(366000, e.GetProperty("ctx").GetInt64());
        Assert.False(e.TryGetProperty("packed", out _));
        Assert.False(Read(User(0), Say(1, 9000)).TryGetProperty("packed", out _));
    }

    [Fact]
    public void ForkedChat_DoesNotGoBackToTheOldLength()
    {
        var e = Read(User(0, "old"), Say(1, 366000, "old"), Pack(2, sid: "old"), User(3, "old"));
        Assert.Equal(48800, e.GetProperty("ctx").GetInt64());
    }

    [Fact]
    public void FoundInTheEarlyPartOfALargeFile()
    {
        var path = Path.GetTempFileName();
        try
        {
            File.WriteAllText(path, string.Join("\n", User(0), Say(1, 366000), Pack(2), Say(3, 71000)) + "\n");
            var s = new TranscriptState(path, "p-1", null);
            DayStats.ScanPrefix(s, new FileInfo(path).Length);
            Assert.Equal((true, 71000), (s.Packed is { Auto: true, To: 48800 }, s.Today.LastContextTokens));
        }
        finally { File.Delete(path); }
    }
}
