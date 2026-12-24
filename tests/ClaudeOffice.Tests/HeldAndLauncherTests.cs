using System.Text;
using ClaudeOffice.Remote;
using Xunit;

namespace ClaudeOffice.Tests;

[Collection("RemoteHub")]
public class HeldAndLauncherTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "co-held-" + Guid.NewGuid().ToString("N"));
    private string LogFile => Path.Combine(_dir, "remote.log");
    private string HeldFile => Path.Combine(_dir, "held.json");
    private static byte[] Hook(string sid) => Encoding.UTF8.GetBytes($"{{\"hook_event_name\":\"Stop\",\"session_id\":\"{sid}\"}}");

    public HeldAndLauncherTests() { Directory.CreateDirectory(_dir); RemoteHub.InstalledForTest = true; }
    public void Dispose() { RemoteHub.InstalledForTest = null; Directory.Delete(_dir, true); }

    [Fact]
    public async Task Held_SurvivesRestart_WordForWord_AndIsDeliveredOnce()
    {
        var text = "첫 줄\n둘째 줄 token=sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";
        new RemoteHub(LogFile).SayFromPc("s1", text);

        var hub = new RemoteHub(LogFile);   // 앱을 다시 켬
        var got = await hub.HandleAsync("listen", Hook("s1"), default).WaitAsync(TimeSpan.FromSeconds(5));
        Assert.EndsWith(text, Encoding.UTF8.GetString(got).TrimEnd());

        using var stop = new CancellationTokenSource();
        var again = new RemoteHub(LogFile).HandleAsync("listen", Hook("s1"), stop.Token);
        Assert.False(again.IsCompleted);   // 한 번 건넨 것은 다시 켜도 또 가지 않는다
        stop.Cancel();
        await again;
    }

    [Fact]
    public void Held_CancelledOrTooOldOrBroken_IsNotRestored()
    {
        var a = new RemoteHub(LogFile);
        a.SayFromPc("s1", "취소할 지시");
        a.CancelQueued("s1");
        Assert.DoesNotContain("취소할 지시", new RemoteHub(LogFile).StateJson());

        string At(double hours) => DateTime.UtcNow.AddHours(-hours).ToString("O");
        File.WriteAllText(HeldFile, $"[null,{{\"Sid\":\"old\",\"Text\":\"묵은 지시\",\"Utc\":\"{At(25)}\"}},{{\"Sid\":\"new\",\"Text\":\"어제 지시\",\"Utc\":\"{At(20)}\"}}]");
        var json = new RemoteHub(LogFile).StateJson();
        Assert.Contains("어제 지시", json);
        Assert.DoesNotContain("묵은 지시", json);

        File.WriteAllText(HeldFile, "[{");
        Assert.DoesNotContain("어제 지시", new RemoteHub(LogFile).StateJson());
    }

    [Fact]
    public void Launcher_FindsNativeAndNpmInstall_SkipsRelativePath()
    {
        string npm = Path.Combine(_dir, "npm"), home = Path.Combine(_dir, "home"), native = Path.Combine(home, ".local", "bin", "claude.exe");
        var inNpm = Path.Combine(npm, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
        Directory.CreateDirectory(npm);
        File.WriteAllText(Path.Combine(npm, "claude.cmd"), "");
        Assert.Null(ClaudeLauncher.FindExe($".;{npm}", home));
        Directory.CreateDirectory(Path.GetDirectoryName(native)!);
        File.WriteAllText(native, "");
        Assert.Equal(native, ClaudeLauncher.FindExe($".;{npm}", home));
        Directory.CreateDirectory(Path.GetDirectoryName(inNpm)!);
        File.WriteAllText(inNpm, "");
        Assert.Equal(inNpm, ClaudeLauncher.FindExe($".;\"{npm}\"", home));
    }

    [Fact]
    public void Launcher_PassesTextAsOneArgument()
    {
        var text = "-p \"따옴표\" & del ; %PATH%\n둘째 줄";
        var psi = ClaudeLauncher.StartInfo(@"C:\x\claude.exe", @"C:\work", text + " ");
        Assert.Equal(["--", text], psi.ArgumentList);
        Assert.False(psi.UseShellExecute);
        Assert.Empty(ClaudeLauncher.StartInfo(@"C:\x\claude.exe", @"C:\work", "  ").ArgumentList);
    }
}
