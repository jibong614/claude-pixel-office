using System.Text.Json;
using ClaudeOffice.Remote;
using Xunit;

namespace ClaudeOffice.Tests;

[Collection("RemoteHub")]
public class PhoneScheduleTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "co-psched-" + Guid.NewGuid().ToString("N"));
    private readonly RemoteHub _hub = new((string?)null);
    private readonly SaySchedule _list;
    private int _n, _changed;

    public PhoneScheduleTests()
    {
        RemoteHub.InstalledForTest = true;
        _hub.Schedule = _list = new SaySchedule(Path.Combine(_dir, "schedule.json"));
        _hub.ScheduleChanged += () => _changed++;
    }

    public void Dispose() { RemoteHub.InstalledForTest = null; if (Directory.Exists(_dir)) Directory.Delete(_dir, true); }

    private void Phone(string kind, string id, string? text = null, int minutes = 30, string sid = "s1")
    {
        var now = DateTimeOffset.UtcNow;
        _hub.FromPhone([new RemoteMsg(kind, sid, id, text, now.ToUnixTimeMilliseconds(), "n" + ++_n, now.AddMinutes(minutes).ToUnixTimeMilliseconds())]);
    }

    private bool? Ack(string id)
    {
        using var doc = JsonDocument.Parse(_hub.StateJson());
        foreach (var a in doc.RootElement.GetProperty("schedAck").EnumerateArray())
            if (a.GetProperty("id").GetString() == id) return a.GetProperty("ok").GetBoolean();
        return null;
    }

    [Fact]
    public void Phone_AddsAndCancels_WithItsOwnId()
    {
        _hub.SetPresence(idle: true, autoMinutes: 3);
        Phone("sched", "p1234567890", "테스트 돌려줘");

        var x = Assert.Single(_list.Items);
        Assert.Equal(("p1234567890", "s1", "테스트 돌려줘"), (x.Id, x.Sid, x.Text));
        Assert.True(Ack("p1234567890"));
        using (var doc = JsonDocument.Parse(_hub.StateJson()))
            Assert.Equal("p1234567890", Assert.Single(doc.RootElement.GetProperty("sched").EnumerateArray()).GetProperty("id").GetString());
        Assert.False(_hub.Away);   // 예약만으로 자리 비움을 켜지 않는다

        Phone("sched", "p1234567890", "같은 번호");   // 같은 번호는 두 번 걸리지 않는다
        Assert.Single(_list.Items);
        Phone("unsched", "p1234567890");
        Assert.Empty(_list.Items);
        Assert.Equal(2, _changed);
    }

    [Fact]
    public void Phone_IsRefused_WhilePcInUse_OrBadTimeOrId()
    {
        Phone("sched", "pinuse12345", "a");                     // PC 를 쓰는 중
        Assert.False(Ack("pinuse12345"));
        _hub.SetPresence(idle: true, autoMinutes: 3);
        Phone("sched", "ptoolate123", "a", minutes: 60 * 25);   // 24시간 넘음
        Phone("sched", "p../../evil", "a");
        Phone("sched", "short", "a");
        Assert.Empty(_list.Items);
        Assert.False(Ack("ptoolate123"));
        Assert.Equal(0, _changed);
    }

    [Fact]
    public async Task StateAndDue_DoNotDeadlock()   // 예약 목록과 허브가 서로를 부르는 두 길을 겹쳐 돌린다
    {
        _hub.SetPresence(idle: true, autoMinutes: 3);
        var a = Task.Run(() => { for (int i = 0; i < 300; i++) _hub.StateJson(); });
        var b = Task.Run(() => { for (int i = 0; i < 300; i++) { _list.Add("s1", "x", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), DateTimeOffset.UtcNow); _list.TakeDue(DateTimeOffset.UtcNow.AddSeconds(1), s => _hub.IsListening(s) ? null : null); } });
        await Task.WhenAll(a, b).WaitAsync(TimeSpan.FromSeconds(20));
    }
}
