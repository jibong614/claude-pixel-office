using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

public class ToolCatalogTests
{
    [Theory]
    [InlineData("Read", Activity.Reading, "📄")]
    [InlineData("NotebookRead", Activity.Reading, "📄")]
    [InlineData("Skill", Activity.Reading, "📚")]
    [InlineData("Edit", Activity.Writing, "✏️")]
    [InlineData("Write", Activity.Writing, "✏️")]
    [InlineData("Grep", Activity.Searching, "🔍")]
    [InlineData("Glob", Activity.Searching, "🔍")]
    [InlineData("Bash", Activity.Running, "⌨️")]
    [InlineData("PowerShell", Activity.Running, "⌨️")]
    [InlineData("WebSearch", Activity.Browsing, "🌐")]
    [InlineData("WebFetch", Activity.Browsing, "🌐")]
    [InlineData("Agent", Activity.Delegating, "👥")]
    [InlineData("Task", Activity.Delegating, "👥")]
    [InlineData("TodoWrite", Activity.Planning, "📋")]
    [InlineData("AskUserQuestion", Activity.Asking, "✋")]
    [InlineData("mcp__sqlite__query", Activity.Working, "🔌")]
    [InlineData("UnknownCustomTool", Activity.Working, "🛠️")]
    public void Classify_ReturnsExpectedActivityAndIcon(string tool, Activity expectedAct, string expectedIcon)
    {
        var (act, icon) = ToolCatalog.Classify(tool);
        Assert.Equal(expectedAct, act);
        Assert.Equal(expectedIcon, icon);
    }

    [Theory]
    [InlineData("mcp__Claude_Browser__browser_batch", Activity.Browsing, "브라우저로 확인하는 중")]
    [InlineData("mcp__computer-use__computer_batch", Activity.Running, "PC 화면을 보며 조작하는 중")]
    [InlineData("mcp__ccd_turn__update_plan", Activity.Planning, "할 일 정리 중")]
    [InlineData("mcp__claude_ai_Claude_Docs__update", Activity.Working, "Claude Docs 쓰는 중")]
    [InlineData("mcp__0f0f0f0f-1111-4222-8333-444444444444__read", Activity.Working, "외부 도구 쓰는 중")]
    public void ConnectedTools_AreDescribedInPlainWords(string tool, Activity act, string text)
    {
        Assert.Equal(act, ToolCatalog.Classify(tool).Activity);
        Assert.Equal(text, ToolCatalog.Describe(tool, default));
    }

    [Theory]
    [InlineData("Edit", true)]
    [InlineData("MultiEdit", true)]
    [InlineData("Write", true)]
    [InlineData("NotebookEdit", true)]
    [InlineData("Read", false)]
    [InlineData("Bash", false)]
    public void IsEditTool_ClassifiesCorrectly(string tool, bool expected)
    {
        Assert.Equal(expected, ToolCatalog.IsEditTool(tool));
    }

    [Theory]
    [InlineData("안녕하세요", true)]
    [InlineData("Claude Office", false)]
    [InlineData("코드 리팩토링 진행", true)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void HasKorean_DetectsHangulAccurately(string? text, bool expected)
    {
        Assert.Equal(expected, ToolCatalog.HasKorean(text));
    }
}
