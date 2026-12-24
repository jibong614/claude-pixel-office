using ClaudeOffice.Hooks;
using ClaudeOffice.Remote;
using Xunit;

namespace ClaudeOffice.Tests;

public class SayScheduleTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "co-sched-" + Guid.NewGuid().ToString("N"));
    private string File1 => Path.Combine(_dir, "schedule.json");
    private static readonly DateTimeOffset Now = new(2026, 1, 5, 9, 0, 0, TimeSpan.Zero);
    private static long Ms(DateTimeOffset t) => t.ToUnixTimeMilliseconds();

    public void Dispose() { if (Directory.Exists(_dir)) Directory.Delete(_dir, true); }

    [Fact]
    public void Due_IsTakenOnce_AndSurvivesRestart()
    {
        Assert.True(new SaySchedule(File1).Add("s1", " 이어서 해줘 ", Ms(Now.AddMinutes(30)), Now));
        var s = new SaySchedule(File1);   // 앱을 다시 켬

        Assert.Empty(s.TakeDue(Now.AddMinutes(29), _ => null));
        var x = Assert.Single(s.TakeDue(Now.AddMinutes(30), _ => null));
        Assert.Equal(("s1", "이어서 해줘", null), (x.Sid, x.Text, x.Fail));
        Assert.Empty(s.TakeDue(Now.AddMinutes(31), _ => null));
        Assert.Empty(new SaySchedule(File1).Items);
    }

    [Fact]
    public void TooLateOrBlocked_IsKeptWithReason_NotSentAgain()
    {
        var s = new SaySchedule(File1);
        s.Add("late", "a", Ms(Now.AddMinutes(1)), Now);
        s.Add("gone", "b", Ms(Now.AddMinutes(12)), Now);

        var due = s.TakeDue(Now.AddMinutes(12), sid => sid == "gone" ? "gone" : null);

        Assert.Equal(["late", "gone"], due.Select(x => x.Fail));
        Assert.Equal(2, s.Items.Count);
        Assert.Empty(s.TakeDue(Now.AddMinutes(13), _ => null));
        s.TakeDue(Now.AddDays(4), _ => null);   // 오래된 것은 저절로 치운다
        Assert.Empty(s.Items);
    }

    [Fact]
    public void Add_RejectsPastTooFarEmptyAndTooMany()
    {
        var s = new SaySchedule(File1);
        Assert.False(s.Add("s", "x", Ms(Now.AddMinutes(-5)), Now));
        Assert.False(s.Add("s", "x", Ms(Now.AddHours(25)), Now));
        Assert.False(s.Add("s", "  ", Ms(Now.AddHours(1)), Now));
        for (int i = 0; i < SaySchedule.MaxItems; i++) Assert.True(s.Add("s", "x", Ms(Now.AddHours(1)), Now));
        Assert.False(s.Add("s", "x", Ms(Now.AddHours(1)), Now));
        Assert.True(s.Remove(s.Items[0].Id));
        Assert.True(s.Add("s", "x", Ms(Now.AddHours(1)), Now));
    }

    [Fact]
    public void BrokenFile_StartsEmpty()
    {
        Directory.CreateDirectory(_dir);
        File.WriteAllText(File1, "[null,{\"id\":\"a\"},");
        Assert.Empty(new SaySchedule(File1).Items);
        File.WriteAllText(File1, "[null,{\"id\":\"a\"}]");
        Assert.Empty(new SaySchedule(File1).Items);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void StopFlag_ExpiresSoonerForIdleEmployee(bool idle)
    {
        var sid = "unittest-" + Guid.NewGuid().ToString("N");
        var path = HookSetup.StopFlagPath(sid)!;
        var hub = new RemoteHub(null);
        try
        {
            hub.RequestStop(sid, idle);
            hub.SweepStopFlags(DateTime.UtcNow);
            Assert.True(File.Exists(path));
            hub.SweepStopFlags(DateTime.UtcNow.AddMinutes(1));
            Assert.Equal(!idle, File.Exists(path));
            hub.SweepStopFlags(DateTime.UtcNow.AddMinutes(11));
            Assert.False(File.Exists(path));
        }
        finally { if (File.Exists(path)) File.Delete(path); }
    }
}
