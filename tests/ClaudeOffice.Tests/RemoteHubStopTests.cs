using ClaudeOffice.Hooks;
using ClaudeOffice.Remote;
using Xunit;

namespace ClaudeOffice.Tests;

// 중단 표시 파일은 %LOCALAPPDATA%\ClaudeOffice\stop-<포트> 에 생긴다 — 실제 앱 폴더와 겹치지 않게 CLAUDEOFFICE_HOOK_PORT 를 바꿔 돌리는 것이 좋다
public class RemoteHubStopTests
{
    [Fact]
    public void RequestStop_LeavesFlagWithMessage_AndSessionEndClearsIt()
    {
        var sid = "unittest-" + Guid.NewGuid().ToString("N");
        var path = HookSetup.StopFlagPath(sid)!;
        var hub = new RemoteHub(null);
        try
        {
            hub.RequestStop(sid);
            Assert.True(File.Exists(path));
            Assert.Contains("🛑", File.ReadAllText(path));   // 훅이 이 글을 그대로 Claude 에게 넘긴다

            hub.OnSessionEnd(sid);
            Assert.False(File.Exists(path));
        }
        finally
        {
            if (File.Exists(path)) File.Delete(path);
        }
    }

    [Fact]
    public void RequestStop_WithUnsafeSessionId_WritesNothingOutsideStopFolder()
    {
        var outside = Path.Combine(HookSetup.StopFlagDir, "..", "unittest-evil");
        var hub = new RemoteHub(null);

        hub.RequestStop("../unittest-evil");

        Assert.False(File.Exists(outside));
    }
}
