using ClaudeOffice.Hooks;
using Xunit;

namespace ClaudeOffice.Tests;

public class HookSetupTests
{
    [Theory]
    [InlineData("0f333fa8-f9b6-4397-b32c-1961efe879b0")]
    [InlineData("agent_abc-123")]
    public void StopFlagPath_SessionIdGoesInsideStopFolder(string sid)
    {
        var path = HookSetup.StopFlagPath(sid);

        Assert.NotNull(path);
        Assert.Equal(HookSetup.StopFlagDir, Path.GetDirectoryName(path));
        Assert.Equal(sid, Path.GetFileName(path));
    }

    // 휴대폰이 보낸 세션 ID 로 중단 표시를 쓰므로, 훅 명령이 알아보지 못하는 글자(경로 구분자 등)면 아무 데도 쓰지 않는다
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("..")]
    [InlineData("../x")]
    [InlineData("a\\b")]
    [InlineData("a/b")]
    [InlineData("C:")]
    [InlineData("세션")]
    [InlineData("CON")]
    [InlineData("nul")]
    [InlineData("COM1")]
    [InlineData("lpt9")]
    public void StopFlagPath_RejectsIdsTheHookCannotMatch(string? sid)
    {
        Assert.Null(HookSetup.StopFlagPath(sid));
    }

    [Fact]
    public void StopFlagPath_RejectsOverlongIds()
    {
        Assert.Null(HookSetup.StopFlagPath(new string('a', 129)));
        Assert.NotNull(HookSetup.StopFlagPath(new string('a', 128)));
    }
}
