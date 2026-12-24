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

    /// <summary>지시를 받은 때(asked)와 걸린 시간의 시작점(job)을 아는 직원.</summary>
    private static string Job(string act, double at, double? done = null, double asked = 0, double? job = null) =>
        Snap(act, Ms0 + (long)(at * Min), Ms0 + (long)(at * Min), done is { } d ? Ms0 + (long)(d * Min) : null)
            .Replace("\"text\"", $"\"asked\":{Ms0 + (long)(asked * Min)},\"job\":{Ms0 + (long)((job ?? asked) * Min)},\"text\"");

    [Fact]
    public void Done_IsMeasuredFromTheInstruction_EvenAfterAQuestion()
    {
        var n = new Notifier();
        Assert.Empty(See(n, Job("running", 0.1)));
        Assert.StartsWith("✋", Assert.Single(See(n, Job("asking", 9))).Title);
        Assert.Empty(See(n, Job("running", 10)));
        var notice = Assert.Single(See(n, Job("idle", 12, done: 12)));
        Assert.StartsWith("✅", notice.Title);
        Assert.Contains("12", notice.Text);
        Assert.Empty(See(n, Job("idle", 13, done: 12)));                       // 한 번만
        Assert.Empty(See(n, Job("running", 20, asked: 20)));
        Assert.Empty(See(n, Job("idle", 21, done: 21, asked: 20)));            // 다음 지시는 금방 끝남
    }

    [Fact]
    public void Done_AppStartedMidway_StillTells_ButNotWhatWasAlreadyDone()
    {
        var n = new Notifier();
        Assert.Empty(See(n, Job("running", 14)));
        Assert.Single(See(n, Job("idle", 15, done: 15)));
        Assert.Empty(See(new Notifier(), Job("idle", 16, done: 15)));
    }

    [Fact]
    public void Done_WokenUpForALittleMore_IsNotToldAgain()
    {
        var n = new Notifier();
        Assert.Empty(See(n, Job("running", 1)));
        Assert.Single(See(n, Job("idle", 12, done: 12)));
        Assert.Empty(See(n, Job("running", 40, job: 28)));
        Assert.Empty(See(n, Job("idle", 41, done: 41, job: 28)));              // 13분째지만 새로 한 것은 1분
    }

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
    public void FinishedAfterWaitingForBackground_IsStillReported()
    {
        var n = new Notifier();
        Assert.Empty(See(n, Snap("working", Ms0, Ms0)));
        Assert.Empty(See(n, Snap("working", Ms0, Ms0 + 24 * Min)));   // 답은 15분에 마쳤고 뒤의 일을 기다렸다
        Assert.StartsWith("✅", Assert.Single(See(n, Snap("idle", Ms0 + 13 * Min, Ms0 + 25 * Min))).Title);
    }

    [Fact]
    public void FinishedWithQuestion_ShowsTheQuestion()
    {
        var n = new Notifier();
        Assert.Empty(See(n, Snap("running", Ms0, Ms0)));
        var notice = Assert.Single(See(n, Snap("idle", Ms0 + 20 * Min, Ms0 + 20 * Min).Replace("\"text\"", "\"ask\":\"FIX?\",\"text\"")));
        Assert.StartsWith("❓", notice.Title);
        Assert.StartsWith("FIX?", notice.Text);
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

    private static string Asked(string json, string ask = "이대로 할까요?") => json.Replace("\"text\"", $"\"ask\":\"{ask}\",\"text\"");

    [Fact]
    public void QuestionLeftUnanswered_IsToldOnce_EvenAfterAShortTask()
    {
        var n = new Notifier();
        Assert.Empty(See(n, Job("running", 0.1)));
        var asked = Asked(Job("idle", 1, done: 1));
        Assert.Empty(See(n, asked));                                           // 바로 답할 수 있으니 잠깐 기다린다
        Assert.Empty(See(n, asked, Ms0 + 3 * Min));
        var notice = Assert.Single(See(n, asked, Ms0 + 4 * Min));
        Assert.StartsWith("❓", notice.Title);
        Assert.Contains("이대로 할까요?", notice.Text);
        Assert.Contains("3", notice.Text);
        Assert.Empty(See(n, asked, Ms0 + 5 * Min));
        Assert.Empty(See(n, Job("running", 6, asked: 6)));                     // 답함 → 같은 말로 다시 물으면 새 질문
        Assert.Single(See(n, Asked(Job("sleeping", 7, done: 7, asked: 6)), Ms0 + 11 * Min));
    }

    [Fact]
    public void QuestionLeftUnanswered_IsNotTold_WhenThereIsNoNeed()
    {
        List<Notice> Later(string json, double at, long seen = 0, bool before = true)
        {
            var n = new Notifier();
            if (before) Assert.Empty(See(n, Job("running", 0.1)));
            See(n, json);
            return See(n, json, Ms0 + (long)(at * Min), seen);
        }
        var asked = Asked(Job("idle", 1, done: 1));
        Assert.Single(Later(asked, 5));
        Assert.Empty(Later(Job("idle", 1, done: 1), 5));                       // 묻지 않고 마침
        Assert.Empty(Later(asked, 5, seen: Ms0 + 2 * Min));                    // 이미 확인함
        Assert.Empty(Later(asked, 5, before: false));                          // 프로그램을 켜기 전에 물어본 것
        Assert.Empty(Later(asked, 30));                                        // PC 가 잠들었다 깨어남
        Assert.Empty(Later(Asked(Job("idle", 12, done: 12)), 16));             // 오래 걸린 일의 알림으로 이미 알림
        App.Settings.NotifyWaiting = false;
        try { Assert.Empty(Later(asked, 5)); }
        finally { App.Settings.NotifyWaiting = true; }
        App.Settings.NotifyDone = false;
        try { Assert.Single(Later(Asked(Job("idle", 12, done: 12)), 16)); }    // 완료 알림을 꺼 두어도 질문은 알린다
        finally { App.Settings.NotifyDone = true; }
    }

    [Fact]
    public void QuestionLeftUnanswered_FromARealRecord()
    {
        var s = new TranscriptState("a.jsonl", "q1", null);
        var n = new Notifier();
        string At(double min) => SnapshotBuilder.Build([s], T0.AddMinutes(min), TimeSpan.FromHours(12));
        Prompt(s, 0);
        Assert.Empty(See(n, At(0.1)));
        Apply(s, new { type = "assistant", timestamp = T0.AddSeconds(30), message = new { id = "m1", model = "claude-opus-5-6", stop_reason = "end_turn",
            content = new object[] { new { type = "text", text = "고쳤습니다.\n\n바로 배포할까요?" } } } });
        Assert.Empty(See(n, At(1)));
        Assert.Contains("바로 배포할까요?", Assert.Single(See(n, At(1), Ms0 + 4 * Min)).Text);
        Assert.Empty(See(n, At(9)));                                           // 조는 모습으로 바뀌어도 한 번만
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
