using System.Diagnostics;
using System.Text;
using ClaudeOffice.Hooks;
using ClaudeOffice.Remote;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>Claude 가 강제로 끝난 뒤 혼자 남은 지시 대기 훅에 지시를 건네지 않는지.</summary>
[Collection("RemoteHub")]
public class HookOwnerTests
{
    private static byte[] Hook(string sid) => Encoding.UTF8.GetBytes($"{{\"hook_event_name\":\"Stop\",\"session_id\":\"{sid}\"}}");
    private static string NewSid() => "unittest-" + Guid.NewGuid().ToString("N");

    [Fact]
    public async Task DeadOwner_InstructionIsHeld_AndGoesToReopenedSession()
    {
        RemoteHub.InstalledForTest = true;
        using var stop = new CancellationTokenSource();
        try
        {
            var hub = new RemoteHub(null);
            var sid = NewSid();
            bool alive = true;
            var orphan = hub.HandleAsync("listen", Hook(sid), stop.Token, () => alive);
            Assert.True(hub.IsListening(sid));

            alive = false;   // 창을 그냥 닫음
            hub.SayFromPc(sid, "이어서 해줘");
            Assert.False(orphan.IsCompleted);
            Assert.True(hub.IsClosed(sid));
            Assert.Contains("\"queued\"", hub.StateJson());

            // 앱을 껐다 켜 다시 붙은 옛 훅도 맡아 둔 지시를 가져가지 못한다
            var again = hub.HandleAsync("listen", Hook(sid), stop.Token, () => false);
            Assert.False(again.IsCompleted);

            // 세션을 다시 열면 그쪽이 받는다
            var reopened = await hub.HandleAsync("listen", Hook(sid), stop.Token, () => true).WaitAsync(TimeSpan.FromSeconds(5));
            Assert.Contains("이어서 해줘", Encoding.UTF8.GetString(reopened));
            Assert.False(hub.IsClosed(sid));
        }
        finally { stop.Cancel(); RemoteHub.InstalledForTest = null; }
    }

    [Fact]
    public void Sweep_DropsOnlyDead_UnknownOwnerStays()
    {
        RemoteHub.InstalledForTest = true;
        using var stop = new CancellationTokenSource();
        try
        {
            var hub = new RemoteHub(null);
            string dead = NewSid(), live = NewSid(), unknown = NewSid();
            bool alive = true;
            _ = hub.HandleAsync("listen", Hook(dead), stop.Token, () => alive);
            _ = hub.HandleAsync("listen", Hook(live), stop.Token, () => true);
            _ = hub.HandleAsync("listen", Hook(unknown), stop.Token);
            alive = false;
            hub.SweepListeners();
            Assert.True(hub.IsClosed(dead));
            Assert.True(hub.IsListening(live));
            Assert.True(hub.IsListening(unknown));
        }
        finally { stop.Cancel(); RemoteHub.InstalledForTest = null; }
    }

    [Fact]
    public void Owner_IsFirstNonShellAncestor_AndMissingParentMeansDead()
    {
        // 셸 → 셸: 바깥 셸이 끝나면 안쪽 셸은 부모를 잃는다. 안쪽 셸은 자기 번호를 파일로 알린다
        var file = Path.Combine(Path.GetTempPath(), "co-owner-" + Guid.NewGuid().ToString("N"));
        var inner = $"[IO.File]::WriteAllText('{file}.tmp', $PID); Move-Item '{file}.tmp' '{file}'; Start-Sleep 25";
        var psi = new ProcessStartInfo("powershell.exe") { UseShellExecute = false, CreateNoWindow = true };
        psi.ArgumentList.Add("-NoProfile");
        psi.ArgumentList.Add("-Command");
        psi.ArgumentList.Add($"$p = Start-Process powershell -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile','-EncodedCommand','{Convert.ToBase64String(Encoding.Unicode.GetBytes(inner))}'; Start-Sleep 25");
        using var outer = Process.Start(psi)!;
        int innerPid = 0;
        try
        {
            Assert.True(SpinWait.SpinUntil(() => File.Exists(file), 20000));
            innerPid = int.Parse(File.ReadAllText(file));

            var owner = HookOwner.OfProcess(innerPid);   // 셸 둘을 지나 이 시험 프로세스
            Assert.NotNull(owner);
            Assert.True(owner());

            outer.Kill();
            outer.WaitForExit();
            var orphan = HookOwner.OfProcess(innerPid);
            Assert.NotNull(orphan);
            Assert.False(orphan());
        }
        finally
        {
            if (!outer.HasExited) outer.Kill();
            if (innerPid > 0) try { using var p = Process.GetProcessById(innerPid); p.Kill(); } catch (ArgumentException) { }
            File.Delete(file);
        }
        Assert.Null(HookOwner.OfProcess(-1));
    }
}
