using System.IO;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>답에 적힌 파일과 주소를 여는 규칙.</summary>
public sealed class SaidLinksTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "co-said-" + Guid.NewGuid().ToString("N"));
    private string Cwd => Path.Combine(_dir, "shop", "web");
    private string Cart => Path.Combine(Cwd, "src", "Cart.cs");
    private string Guide => Path.Combine(_dir, "shop", "docs", "안내 글.md");

    public SaidLinksTests()
    {
        foreach (var f in new[] { Cart, Guide, Path.Combine(_dir, "out.txt") }) { Directory.CreateDirectory(Path.GetDirectoryName(f)!); File.WriteAllText(f, "x"); }
        Directory.CreateDirectory(Path.Combine(_dir, "shop", ".git"));
    }
    public void Dispose() { try { Directory.Delete(_dir, true); } catch (IOException) { } }

    [Fact]
    public void FindsTheFile_HoweverItWasWritten()
    {
        foreach (var said in new[] { Cart, Cart.Replace('\\', '/'), "/" + char.ToLower(Cart[0]) + Cart[2..].Replace('\\', '/'), "src/Cart.cs", @"src\Cart.cs:12", "src/Cart.cs:12-20", "src/Cart.cs#L12-L20", "./src/Cart.cs", "file:///" + Cart.Replace('\\', '/') })
            Assert.Equal(Cart, SaidLinks.PathOf(said, Cwd), ignoreCase: true);
        Assert.Equal(Guide, SaidLinks.PathOf("docs/안내%20글.md", Cwd));             // 저장소의 맨 위에서 본 경로
        Assert.Equal(Path.Combine(Cwd, "src"), SaidLinks.PathOf(Path.Combine(Cwd, "src"), null));
        Assert.Null(SaidLinks.PathOf("Cart.cs", Cwd));
        Assert.Equal(Cart, SaidLinks.PathOf("Cart.cs", Cwd, [Cart]));                 // 이번에 고친 파일은 이름만으로도
    }

    [Theory]
    [InlineData("src/None.cs")]
    [InlineData("src")]
    [InlineData("out.txt")]                       // 저장소 바깥까지 올라가 찾지 않는다
    [InlineData(@"\\server\share\a.txt")]
    [InlineData("//server/share/a.txt")]
    [InlineData("file://server/share/a.txt")]
    [InlineData(@"\\?\C:\Windows")]
    [InlineData("src/Cart.cs:stream")]
    [InlineData("src/Cart.cs\" /root,C:")]
    [InlineData("C:")]
    [InlineData("%5C%5Cserver%5Cshare%5Ca.txt")]
    [InlineData(null)]
    public void NeverPointsElsewhere(string? said) => Assert.Null(SaidLinks.PathOf(said, Cwd, [Cart]));

    [Fact]
    public void OnlyOrdinaryWebAddresses()
    {
        Assert.Equal("https://example.com/a?b=1", SaidLinks.WebOf("https://example.com/a?b=1"));
        Assert.Equal("http://localhost:3000/", SaidLinks.WebOf("http://localhost:3000"));
        foreach (var bad in new[] { "javascript:alert(1)", "file:///C:/a.exe", "ms-settings:privacy", "https://me:pw@example.com/", "example.com", @"\\server\a", "" })
            Assert.Null(SaidLinks.WebOf(bad));
    }
}
