using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>오류로 멈춘 직원 표시와 오래 기다릴 때 다시 알림.</summary>
public class FailedAndReminderTests
{
    private const long Min = 60_000;
    private static readonly DateTime T0 = new(2026, 12, 25, 1, 0, 0, DateTimeKind.Utc);
    private static readonly long Ms0 = new DateTimeOffset(T0).ToUnixTimeMilliseconds();

    private static void Apply(TranscriptState s, object line) => TranscriptParser.Apply(s, JsonSerializer.SerializeToUtf8Bytes(line));

    private static void Prompt(TranscriptState s, int sec) =>
        Apply(s, new { type = "user", timestamp = T0.AddSeconds(sec), message = new { role = "user", content = "해 줘" } });

    private static void Fail(TranscriptState s, int sec, string? error, string text) =>
        Apply(s, new { type = "assistant", timestamp = T0.AddSeconds(sec), isApiErrorMessage = true, error,
            message = new { id = "e" + sec, model = "<synthetic>", stop_reason = "stop_sequence", content = new object[] { new { type = "text", text } } } });

    private static JsonElement Employee(TranscriptState s, DateTime now) =>
        JsonDocument.Parse(SnapshotBuilder.Build([s], now, TimeSpan.FromHours(12))).RootElement.GetProperty("sessions")[0];

    [Theory]
    [InlineData("authentication_failed", "Failed to authenticate: OAuth session expired", "로그인이 풀려 멈춤")]
    [InlineData("rate_limit", "You've hit your limit", "사용 한도에 걸려 멈춤")]
    [InlineData(null, "API Error: 529 Overloaded", "서버 문제로 멈춤")]
    [InlineData(null, "something else", "오류로 멈춤")]
    public void ApiError_StaysFailed_UntilNextInstruction(string? error, string text, string label)
    {
        var s = new TranscriptState("a.jsonl", "f1", null);
        Prompt(s, 0);
        Fail(s, 5, error, text);
        var e = Employee(s, T0.AddMinutes(30));   // 쉬는 직원이면 5분 뒤 졸지만, 멈춘 직원은 그대로여야 한다
        Assert.Equal("failed", e.GetProperty("act").GetString());
        Assert.Equal(label, e.GetProperty("text").GetString());
        Assert.False(e.TryGetProperty("done", out _));

        Prompt(s, 3600);
        Assert.Equal("thinking", Employee(s, T0.AddSeconds(3601)).GetProperty("act").GetString());
    }

    private static string Snap(string act, long since, long now, long? done = null) => JsonSerializer.Serialize(new
    {
        now, hooks = new { state = "on" },
        sessions = new[] { done is { } d
            ? (object)new { id = "s1", name = "결제", act, since, text = "글", team = "acme", done = d }
            : new { id = "s1", name = "결제", act, since, text = "글", team = "acme" } },
    });

    private static List<Notice> See(Notifier n, string json, long? at = null, long seen = 0) => n.OnSnapshot(json, (_, name) => name, _ => seen, at);

    [Fact]
    public void Failed_IsNotReportedAsFinished()
    {
        var n = new Notifier();
        Assert.Empty(See(n, Snap("running", Ms0, Ms0)));
        var notice = Assert.Single(See(n, Snap("failed", Ms0 + 20 * Min, Ms0 + 20 * Min)));   // 완료 알림 기준(10분)보다 오래 일하다 멈춤
        Assert.StartsWith("⚠️", notice.Title);
        Assert.DoesNotContain("마쳤", notice.Title);
    }

    [Fact]
    public void LongWait_IsRepeatedThreeTimes_WithoutNewSnapshot()
    {
        var n = new Notifier();
        var json = Snap("waiting", Ms0, Ms0);   // 모두 조용해서 스냅샷이 그대로인 경우
        Assert.Single(See(n, json));
        Assert.Empty(See(n, json, Ms0 + 9 * Min));
        for (int i = 1; i <= 3; i++)
        {
            Assert.Contains($"{i * 10}분째", Assert.Single(See(n, json, Ms0 + i * 10 * Min)).Title);
            Assert.Empty(See(n, json, Ms0 + i * 10 * Min + 15_000));
        }
        Assert.Empty(See(n, json, Ms0 + 60 * Min));

        Assert.Empty(See(n, Snap("running", Ms0 + 61 * Min, Ms0 + 61 * Min)));          // 답을 받았다가
        Assert.Single(See(n, Snap("asking", Ms0 + 62 * Min, Ms0 + 62 * Min)));          // 다시 기다리면 처음부터 센다
        Assert.Single(See(n, Snap("asking", Ms0 + 62 * Min, Ms0 + 62 * Min), Ms0 + 72 * Min));
    }

    [Fact]
    public void WaitFromBeforeStart_IsNeverRepeated()
    {
        var n = new Notifier();
        var json = Snap("waiting", Ms0, Ms0 + 30 * Min);
        Assert.Empty(See(n, json));
        Assert.Empty(See(n, json, Ms0 + 45 * Min));
    }

    [Fact]
    public void FinishedWork_IsRemindedOnce_OnlyWhenTurnedOnAndUnseen()
    {
        var json = Snap("idle", Ms0, Ms0, done: Ms0);
        Assert.Empty(See(new Notifier(), json, Ms0 + 11 * Min));   // 기본은 끔
        App.Settings.NotifyAgainDone = true;
        try
        {
            var n = new Notifier();
            Assert.Empty(See(n, json, Ms0 + 9 * Min));
            Assert.StartsWith("📋", Assert.Single(See(n, json, Ms0 + 11 * Min)).Title);
            Assert.Empty(See(n, json, Ms0 + 12 * Min));
            Assert.Empty(See(new Notifier(), json, Ms0 + 11 * Min, seen: Ms0));   // 이미 확인함
        }
        finally { App.Settings.NotifyAgainDone = false; }
    }
}
