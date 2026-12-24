using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

public class DayStatsTests
{
    [Fact]
    public void ContextTokens_UpdatesFromAssistantUsage()
    {
        var stats = new DayStats();
        var now = DateTime.UtcNow;

        string jsonAssistant = @"{
            ""type"": ""assistant"",
            ""message"": {
                ""id"": ""msg-100"",
                ""usage"": {
                    ""input_tokens"": 50000,
                    ""cache_creation_input_tokens"": 10000,
                    ""cache_read_input_tokens"": 25000,
                    ""output_tokens"": 1500
                }
            }
        }";

        using var doc = JsonDocument.Parse(jsonAssistant);
        stats.Add(doc.RootElement, "assistant", now);

        // LastContextTokens = input + cache_read + cache_creation = 50000 + 25000 + 10000 = 85000
        Assert.Equal(85000, stats.LastContextTokens);

        var bucket = stats.GetDay(now.ToLocalTime());
        Assert.NotNull(bucket);
        Assert.True(bucket.Messages.ContainsKey("msg-100"));
        Assert.Equal(50000, bucket.Messages["msg-100"].In);
        Assert.Equal(1500, bucket.Messages["msg-100"].Out);
    }

    [Fact]
    public void SystemNotice_IsNotPrompt_AndWaitingForItIsWork()
    {
        var s = Talk("a", Line("a", 0, true, "빌드해줘"), Line("a", 1, false, "m1"), Line("a", 6, true, "<task-notification>끝</task-notification>"), Line("a", 7, false, "m2"));
        var days = s.Today.GetRange(DateTime.Now.Date.AddDays(-1), DateTime.Now.Date).ToList();
        Assert.Equal((1, 7 * 60_000L), (days.Sum(b => b.Prompts), days.Sum(b => b.WorkMs)));
    }

    [Fact]
    public void WorkAcrossMidnight_IsCounted()
    {
        var stats = new DayStats();
        var midnight = DateTime.Now.Date;
        using var user = JsonDocument.Parse(Line("a", 0, true, "일"));
        using var ai = JsonDocument.Parse(Line("a", 0, false, "m1"));
        stats.Add(user.RootElement, "user", midnight.AddMinutes(-9).ToUniversalTime());
        stats.Add(ai.RootElement, "assistant", midnight.AddMinutes(1).ToUniversalTime());
        Assert.Equal(10 * 60_000L, stats.GetDay(midnight)!.WorkMs);
    }

    private static readonly DateTime T0 = DateTime.UtcNow.AddMinutes(-30);

    private static string Line(string sid, int min, bool user, string id) => JsonSerializer.Serialize(user
        ? new { type = "user", sessionId = sid, timestamp = T0.AddMinutes(min).ToString("o"), message = (object)new { role = "user", content = id } }
        : new { type = "assistant", sessionId = sid, timestamp = T0.AddMinutes(min).ToString("o"), message = (object)new { id, content = Array.Empty<object>(), usage = new { input_tokens = 100, output_tokens = 10 } } });

    private static TranscriptState Talk(string file, params string[] lines)
    {
        var s = new TranscriptState(file + ".jsonl", file, null) { StartedUtc = T0, FileWriteUtc = DateTime.UtcNow };
        foreach (var l in lines) TranscriptParser.Apply(s, System.Text.Encoding.UTF8.GetBytes(l));
        return s;
    }

    /// <summary>직원 → (일주일 지시 수, 출력 토큰). 일한 것이 없으면 (0, 0).</summary>
    private static Dictionary<string, (int, long)> Week(params TranscriptState[] all)
    {
        using var doc = JsonDocument.Parse(SnapshotBuilder.Build(all, DateTime.UtcNow, TimeSpan.FromHours(12)));
        return doc.RootElement.GetProperty("sessions").EnumerateArray().ToDictionary(e => e.GetProperty("id").GetString()!,
            e => e.TryGetProperty("week", out var w) ? (w.GetProperty("prompts").GetInt32(), w.GetProperty("out").GetInt64()) : (0, 0L));
    }

    private static readonly string[] Old = [Line("a", 0, true, "첫 일"), Line("a", 1, false, "m1")];

    [Fact]
    public void ForkedTalk_CountsCopiedPartOnlyOnce()
    {
        var a = Talk("a", Old);
        var b = Talk("b", [.. Old, Line("b", 5, true, "이어서"), Line("b", 6, false, "m2")]);
        var week = Week(a, b);
        Assert.Equal((1, 10L), week["a"]);
        Assert.Equal((1, 10L), week["b"]);
        Assert.Equal(100, b.Today.LastContextTokens);
    }

    [Fact]
    public void ForkedTalk_WithoutOriginal_IsCountedByOneFork()
    {
        var b = Talk("b", [.. Old, Line("b", 5, true, "이어서")]);
        var c = Talk("c", [.. Old, Line("a", 3, true, "둘째 일"), Line("c", 7, true, "다르게")]);
        var week = Week(b, c);
        Assert.Equal((1, 0L), week["b"]);
        Assert.Equal((3, 10L), week["c"]);   // 더 뒤까지 베낀 쪽
    }

    [Fact]
    public void FreshFork_KeepsContextSize()
    {
        Assert.Equal(100, Talk("b", Old).Today.LastContextTokens);
    }

    [Fact]
    public void Add_CountsPromptsOnUserMessage()
    {
        var stats = new DayStats();
        var now = DateTime.UtcNow;

        string jsonUser = @"{
            ""type"": ""user"",
            ""message"": {
                ""content"": ""Hello Claude""
            }
        }";

        using var doc = JsonDocument.Parse(jsonUser);
        stats.Add(doc.RootElement, "user", now);

        var bucket = stats.GetDay(now.ToLocalTime());
        Assert.NotNull(bucket);
        Assert.Equal(1, bucket.Prompts);
    }
}
