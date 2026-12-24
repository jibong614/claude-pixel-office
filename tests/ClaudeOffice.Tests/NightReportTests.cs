using System.IO;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

public sealed class NightReportTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "co-night-" + Guid.NewGuid().ToString("N"));
    private static readonly DateTime T0 = DateTime.UtcNow.Date.AddDays(-1).AddHours(12);

    public void Dispose() { try { Directory.Delete(_root, true); } catch (IOException) { } }

    private static string Ts(int min) => T0.AddMinutes(min).ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
    private static string User(int min, string text) => JsonSerializer.Serialize(new { type = "user", timestamp = Ts(min), cwd = @"C:\Projects\acme\shop", message = new { role = "user", content = text } });
    private static string Done(int min, string id, string text) => JsonSerializer.Serialize(new { type = "assistant", timestamp = Ts(min), message = new { id, role = "assistant", stop_reason = "end_turn", content = new[] { new { type = "text", text } } } });
    private static string Fail(int min, string id) => JsonSerializer.Serialize(new { type = "assistant", timestamp = Ts(min), isApiErrorMessage = true, error = "rate_limit", message = new { id, model = "<synthetic>", content = new[] { new { type = "text", text = "usage limit" } } } });

    private void Write(string sid, params string[] lines)
    {
        var dir = Directory.CreateDirectory(Path.Combine(_root, "C--Projects-acme-shop"));
        File.WriteAllText(Path.Combine(dir.FullName, sid + ".jsonl"), string.Join("\n", lines) + "\n");
    }

    private NightLog Build(int from, int to) => NightReport.Build(_root, T0.AddMinutes(from), T0.AddMinutes(to));

    [Fact]
    public void 시간대_안에서_끝난_일만_새것부터()
    {
        Write("a", User(0, "저녁 일"), Done(5, "m1", "저녁에 끝"), User(20, "밤 일"), Done(30, "m2", "밤에\n끝"), User(90, "아침 일"), Done(95, "m3", "아침에 끝"));
        Write("b", User(40, "다른 일"), Done(50, "m4", "다른 끝"), User(55, "아직 하는 일"));
        var log = Build(10, 60);
        Assert.Equal(["다른 일", "밤 일"], log.Items.Select(x => x.Prompt));
        Assert.Equal("밤에 끝", log.Items[1].Reply);
        Assert.Equal("acme/shop", log.Items[1].Team);
        Assert.False(log.Cut);
    }

    [Fact]
    public void 한_지시는_한_번만_세고_마지막_결과를_쓴다()
    {
        Write("a", User(0, "일"), Fail(5, "e1"), Done(10, "m1", "중간 보고"), Done(20, "m2", "다 했습니다"), User(30, "둘째"), Fail(35, "e2"));
        var log = Build(0, 60);
        Assert.Equal(2, log.Items.Count);
        Assert.NotNull(log.Items[0].Fail);
        Assert.Null(log.Items[1].Fail);
        Assert.Equal("다 했습니다", log.Items[1].Reply);
    }

    [Fact]
    public void 갈라져_나온_대화의_같은_답은_두_번_세지_않는다()
    {
        Write("a", User(0, "일"), Done(5, "m1", "끝"));
        Write("b", User(0, "일"), Done(5, "m1", "끝"), User(10, "이어서"), Done(15, "m2", "이어서 끝"));
        Assert.Equal(2, Build(0, 60).Items.Count);
    }

    [Fact]
    public void 긴_기록은_시작_시각까지_넓혀_읽고_깨진_줄은_넘긴다()
    {
        var big = JsonSerializer.Serialize(new { type = "system", timestamp = Ts(3), pad = new string('x', 1024 * 1024) });
        Write("a", [User(-200, "옛 일"), Done(-190, "m0", "옛 끝"), User(0, "첫 일"), Done(2, "m1", "첫 끝"), .. Enumerable.Repeat(big, 6), User(20, "나중 일"), Done(30, "m2", "나중 끝"), "{ 깨진 줄"]);
        var log = Build(0, 60);
        Assert.Equal(["나중 일", "첫 일"], log.Items.Select(x => x.Prompt));
        Assert.False(log.Cut);
    }

    [Fact]
    public void 비밀_키는_가리고_폴더가_없으면_빈_목록()
    {
        Assert.Empty(Build(0, 60).Items);
        Write("a", User(0, "일"), Done(5, "m1", "키는 sk-ant-" + new string('a', 30)));
        Assert.DoesNotContain("sk-ant", Build(0, 60).Items[0].Reply);
    }
}
