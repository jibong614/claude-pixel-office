using System.IO;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

public sealed class YearLedgerTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "co-year-" + Guid.NewGuid().ToString("N"));
    private static readonly DateTime Noon = DateTime.Now.Date.AddDays(-3).AddHours(12);   // 이 PC 시각으로 낮 12시
    private string Root => Path.Combine(_dir, "projects");
    private string Book => Path.Combine(_dir, "year.json");

    public YearLedgerTests() => Directory.CreateDirectory(Path.Combine(Root, "C--acme"));
    public void Dispose() { try { Directory.Delete(_dir, true); } catch (IOException) { } }

    private static string Ts(double min) => Noon.AddMinutes(min).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
    private static string User(string sid, double min, string text) => JsonSerializer.Serialize(new { type = "user", sessionId = sid, timestamp = Ts(min), message = new { role = "user", content = text } });
    private static string Ai(string sid, double min, string id, int tokens, bool tool = false) => JsonSerializer.Serialize(new { type = "assistant", sessionId = sid, timestamp = Ts(min),
        message = new { id, role = "assistant", content = new object[] { tool ? new { type = "tool_use", name = "Read" } : new { type = "text", text = "네" } }, usage = new { output_tokens = tokens } } });

    private string PathOf(string file) => Path.Combine(Root, "C--acme", file + ".jsonl");
    private void Append(string file, params string[] lines) => File.AppendAllText(PathOf(file), string.Concat(lines.Select(l => l + "\n")));
    private YearDay Only(YearLedger l) => Assert.Single(l.Update(Root).Days);

    [Fact]
    public void 늘어난_만큼만_더하고_다시_열어도_이어_센다()
    {
        Append("a", User("a", 0, "일"), Ai("a", 2, "m1", 10, tool: true), Ai("a", 2, "m1", 30), Ai("a", 5, "m2", 5));
        var d = Only(new YearLedger(Book));
        Assert.Equal((5 * 60_000L, 1, 1, 35L), (d.Work, d.Prompts, d.Tools, d.Out));
        Assert.Equal(d, Only(new YearLedger(Book)));   // 바뀐 것이 없으면 그대로

        Append("a", User("a", 60, "둘째"), Ai("a", 61, "m3", 7));
        d = Only(new YearLedger(Book));
        Assert.Equal((6 * 60_000L, 2, 42L), (d.Work, d.Prompts, d.Out));
    }

    [Fact]
    public void 갈라진_대화가_베낀_줄은_한_번만_센다()
    {
        string[] old = [User("a", 0, "일"), Ai("a", 2, "m1", 10)];
        Append("a", old);
        Append("b", [.. old, User("b", 10, "이어서"), Ai("b", 11, "m2", 5)]);
        var sum = new YearLedger(Book).Update(Root);
        Assert.Equal((2, 15L), (sum.Days[0].Prompts, sum.Days[0].Out));
        Assert.Equal(2, sum.Talks[Noon.Year.ToString()]);
    }

    [Fact]
    public void 번호를_바꿔_베낀_줄도_같이_읽으면_한_번만_센다()
    {
        static string Line(string sid) => JsonSerializer.Serialize(new { type = "user", uuid = "u1", sessionId = sid, timestamp = Ts(0), message = new { role = "user", content = "일" } });
        Append("a", Line("a"));
        Append("b", Line("b"), User("b", 5, "이어서"));
        Assert.Equal(2, Only(new YearLedger(Book)).Prompts);
    }

    [Fact]
    public void 기록이_지워져도_장부에는_남고_덜_써진_줄은_다음에_센다()
    {
        var ledger = new YearLedger(Book);
        var last = Ai("a", 3, "m1", 10);
        Append("a", User("a", 0, "일"));
        File.AppendAllText(PathOf("a"), last[..40]);
        Assert.Equal(0, Only(ledger).Out);
        File.AppendAllText(PathOf("a"), last[40..] + "\n");
        Assert.Equal(10, Only(ledger).Out);
        File.Delete(PathOf("a"));
        Assert.Equal(10, Only(new YearLedger(Book)).Out);
    }

    [Fact]
    public void 사람이_한_지시만_세고_밤_지시를_따로_센다()
    {
        Append("a", User("a", 0, "낮 일"), User("a", 1, "<task-notification>끝</task-notification>"), User("a", 2, "[Request interrupted by user]"), User("a", 11 * 60, "밤 일"));
        var d = Only(new YearLedger(Book));
        Assert.Equal((2, 1), (d.Prompts, d.Night));
    }

    [Theory]   // 2026-12-21 = 월요일
    [InlineData("2026-12-23", 3, 3, "2026-12-21", "2026-12-22", "2026-12-23")]
    [InlineData("2026-12-24", 3, 3, "2026-12-21", "2026-12-22", "2026-12-23")]                 // 오늘은 아직
    [InlineData("2026-12-25", 0, 3, "2026-12-21", "2026-12-22", "2026-12-23")]                 // 목요일을 쉼
    [InlineData("2026-12-21", 2, 2, "2026-12-18", "2026-12-21")]                               // 주말은 쉬어도 이어짐
    [InlineData("2026-12-21", 3, 3, "2026-12-18", "2026-12-19", "2026-12-21")]                 // 토요일에 일하면 하루로 셈
    [InlineData("2026-12-22", 1, 2, "2026-12-17", "2026-12-18", "2026-12-22")]                 // 월요일을 쉼
    [InlineData("2026-12-21", 0, 0)]
    public void 연속_출근(string today, int count, int best, params string[] days) =>
        Assert.Equal(new StreakDto(count, best, days.LastOrDefault()), YearLedger.StreakOf(days.Reverse(), DateTime.Parse(today)));

    [Fact]
    public void 직원별_누적은_날이_바뀌고_기록이_지워져도_쌓인다()
    {
        Append("a", User("a", 0, "일"), Ai("a", 5, "m1", 1, tool: true), User("a", 24 * 60, "다음 날"), Ai("a", 24 * 60 + 10, "m2", 1, tool: true));
        Append("b", User("b", 0, "다른 직원"));
        new YearLedger(Book).Update(Root);
        File.Delete(PathOf("a"));

        var later = new YearLedger(Book);
        Assert.Empty(later.Careers);
        Assert.Null(later.Streak);
        later.Preload();
        Assert.Equal(new CareerDto(15 * 60_000L, 2, 0, 2), later.Careers["a"]);

        var s = new TranscriptState("a.jsonl", "a", null) { StartedUtc = DateTime.UtcNow, FileWriteUtc = DateTime.UtcNow };
        TranscriptParser.Apply(s, System.Text.Encoding.UTF8.GetBytes(User("a", (DateTime.Now - Noon).TotalMinutes, "지금")));
        using var doc = JsonDocument.Parse(SnapshotBuilder.Build([s], DateTime.UtcNow, TimeSpan.FromHours(12), ledger: later));
        Assert.Equal(2, doc.RootElement.GetProperty("sessions")[0].GetProperty("career").GetProperty("prompts").GetInt32());
        Assert.Equal(later.Streak!.Last, doc.RootElement.GetProperty("streak").GetProperty("last").GetString());
    }

    [Fact]
    public void 깨진_장부는_남겨_두고_새로_센다()
    {
        File.WriteAllText(Book, "{ 깨짐");
        Append("a", User("a", 0, "일"));
        Assert.Equal(1, Only(new YearLedger(Book)).Prompts);
        Assert.True(File.Exists(Book + ".broken"));
        Assert.DoesNotContain("일", File.ReadAllText(Book));   // 대화 내용은 적지 않는다
    }
}
