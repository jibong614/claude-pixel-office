using System.IO;
using System.Text;
using System.Text.Json;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>직원이 건네준 파일: 기록에서 읽기, 미리 보기.</summary>
public sealed class GivenTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "co-given-" + Guid.NewGuid().ToString("N"));
    public GivenTests() => Directory.CreateDirectory(_dir);
    public void Dispose() { try { Directory.Delete(_dir, true); } catch (IOException) { } }

    private static readonly DateTime Start = DateTime.UtcNow.AddMinutes(-60);
    private static string At(double min) => Start.AddMinutes(min).ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
    private static string Give(double min, string? caption, params string[] files) => JsonSerializer.Serialize(new { type = "assistant", sessionId = "g-1", cwd = @"C:\Projects\shop", timestamp = At(min),
        message = new { id = "m" + min, role = "assistant", model = "claude-opus-5-6", content = new object[] { new { type = "tool_use", id = "t" + min, name = "SendUserFile", input = new { files, caption, status = "normal" } } } } });
    private static string Result(double min, double of, bool error = false) => JsonSerializer.Serialize(new { type = "user", sessionId = "g-1", timestamp = At(min),
        message = new { role = "user", content = new object[] { new { type = "tool_result", tool_use_id = "t" + of, is_error = error, content = "x" } } } });

    private static JsonElement See(TranscriptState s) =>
        JsonDocument.Parse(SnapshotBuilder.Build([s], Start.AddMinutes(30), TimeSpan.FromDays(3))).RootElement.GetProperty("sessions")[0];
    private static TranscriptState Read(params string[] lines)
    {
        var s = new TranscriptState("g.jsonl", "g-1", null);
        foreach (var l in lines) TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(l));
        return s;
    }
    private static string[] Names(JsonElement e) => e.TryGetProperty("given", out var g) ? g.EnumerateArray().Select(x => Path.GetFileName(x.GetProperty("path").GetString()!)).ToArray() : [];

    [Fact]
    public void NewestFirst_WithCaption_AndFullPath()
    {
        var e = See(Read(Give(1, "첫 화면", @"C:\a\one.png"), Result(2, 1), Give(3, null, "docs/two.md", @"C:\a\three.png"), Result(4, 3)));
        Assert.Equal(["two.md", "three.png", "one.png"], Names(e));
        var g = e.GetProperty("given");
        Assert.Equal(@"C:\Projects\shop\docs\two.md", g[0].GetProperty("path").GetString());
        Assert.False(g[0].TryGetProperty("cap", out _));
        Assert.Equal("첫 화면", g[2].GetProperty("cap").GetString());
        Assert.Empty(Names(See(Read(Result(1, 9)))));
    }

    [Fact]
    public void SameFileAgain_MovesUp_AndFailedOnesAreDropped()
    {
        Assert.Equal(["one.png", "two.png"], Names(See(Read(Give(1, "처음", @"C:\a\one.png"), Give(2, null, @"C:\a\two.png"), Give(3, "고침", @"C:\A\one.png")))));
        Assert.Equal(["one.png"], Names(See(Read(Give(1, null, @"C:\a\one.png"), Result(2, 1), Give(3, null, @"C:\a\none.png"), Result(4, 3, error: true)))));
        Assert.Equal(12, Names(See(Read(Enumerable.Range(1, 20).Select(i => Give(i, null, $@"C:\a\{i}.png")).ToArray()))).Length);
    }

    [Fact]
    public void ReadsTheEarlierPartOfALongRecord()
    {
        var file = Path.Combine(_dir, "g-1.jsonl");
        File.WriteAllText(file, Give(1, "앞", @"C:\a\early.png") + "\n");
        var s = new TranscriptState(file, "g-1", null);
        TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(Give(5, "뒤", @"C:\a\late.png")));
        DayStats.ScanPrefix(s, new FileInfo(file).Length);
        Assert.Equal(["late.png", "early.png"], Names(See(s)));
    }

    [Fact]
    public void Preview_IsSmall_AndSaysWhenTheFileIsGone()
    {
        string Save(string name, int w, int h)
        {
            var enc = new PngBitmapEncoder();
            enc.Frames.Add(BitmapFrame.Create(BitmapSource.Create(w, h, 96, 96, PixelFormats.Gray8, null, new byte[w * h], w)));
            var p = Path.Combine(_dir, name);
            using var fs = File.Create(p);
            enc.Save(fs);
            return p;
        }
        BitmapFrame Shown(string p)
        {
            var (gone, img) = GivenPreview.Of(p);
            Assert.False(gone);
            return BitmapFrame.Create(new MemoryStream(Convert.FromBase64String(img!["data:image/png;base64,".Length..])));
        }
        var wide = Shown(Save("넓은 그림 50%.png", 2000, 500));
        Assert.Equal((640, 160), (wide.PixelWidth, wide.PixelHeight));
        Assert.Equal(400, Shown(Save("tall.png", 100, 4000)).PixelHeight);
        Assert.Equal(20, Shown(Save("small.png", 20, 20)).PixelWidth);

        var text = Path.Combine(_dir, "a.md"); File.WriteAllText(text, "x");
        var broken = Path.Combine(_dir, "b.png"); File.WriteAllText(broken, "그림이 아님");
        Assert.Equal((false, null), GivenPreview.Of(text));
        Assert.Equal((false, null), GivenPreview.Of(broken));
        foreach (var gone in new[] { Path.Combine(_dir, "none.png"), @"\\server\share\a.png", "//server/share/a.png", "a.png", "" })
            Assert.Equal((true, null), GivenPreview.Of(gone));
    }

    [Fact]
    public void ToolsHadTheWrongWords()
    {
        var none = JsonDocument.Parse("{}").RootElement;
        Assert.Equal("결과 보고하는 중", ToolCatalog.Describe("SubagentHandback", none));
        Assert.Equal("터미널 화면 보는 중", ToolCatalog.Describe("mcp__terminal__read_terminal", none));
        Assert.Equal("실행 멈추는 중", ToolCatalog.Describe("mcp__terminal__stop_terminal_tab", none));
        Assert.Equal("터미널에서 실행하는 중", ToolCatalog.Describe("mcp__terminal__run_in_terminal", none));
        Assert.Equal(Activity.Reading, ToolCatalog.Classify("mcp__terminal__read_terminal").Activity);
        Assert.Equal(Activity.Talking, ToolCatalog.Classify("SubagentHandback").Activity);
    }
}
