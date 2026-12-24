using System.IO;
using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>근무 일지의 "남긴 커밋".</summary>
public sealed class CommitLogTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "co-commit-" + Guid.NewGuid().ToString("N"));
    private static readonly DateTime Now = DateTime.Now;
    public void Dispose() { try { Directory.Delete(_dir, true); } catch (IOException) { } }

    private static string Id(char c) => new(c, 40);
    private static string Line(char from, char to, double hoursAgo, string what) =>
        $"{Id(from)} {Id(to)} Kim Lee <me@example.com> {new DateTimeOffset(Now.AddHours(-hoursAgo)).ToUnixTimeSeconds()} +0900\t{what}\n";

    private string Repo(string name, params string[] lines)
    {
        var logs = Path.Combine(_dir, name, ".git", "logs");
        Directory.CreateDirectory(logs);
        File.WriteAllText(Path.Combine(logs, "HEAD"), string.Concat(lines));
        return Path.Combine(_dir, name);
    }

    private static List<string> Titles(CommitLog log, params string[] dirs)
    {
        log.Update(dirs, Now);
        return log.Latest?.Select(c => c.Repo + ": " + c.Title).ToList() ?? [];
    }

    [Fact]
    public void OnlyMyCommitsOfTheLastWeek_NewestFirst()
    {
        var shop = Repo("shop", Line('0', 'a', 24 * 9, "commit (initial): 옛것"), Line('a', 'b', 5, "commit: 장바구니 고침"),
            Line('b', 'c', 4, "pull origin main: Fast-forward"), Line('c', 'd', 3, "commit (merge): Merge branch 'x'"), Line('d', 'e', 2, "checkout: moving from a to b"));
        var api = Repo("api", Line('1', '2', 1, "commit: fix: retry"));
        Directory.CreateDirectory(Path.Combine(shop, "src", "Cart"));
        Assert.Equal(["api: fix: retry", "shop: 장바구니 고침"], Titles(new(), Path.Combine(shop, "src", "Cart"), shop, api, Path.Combine(_dir, "none")));
        Assert.Empty(Titles(new(), _dir));
    }

    [Fact]
    public void RewrittenAndUndoneCommits_AreNotCountedTwice()
    {
        var log = new CommitLog();
        var a = Line('a', 'b', 9, "commit: 하나"); var b = Line('b', 'c', 8, "commit: 둘"); var amend = Line('c', 'd', 7, "commit (amend): 둘 다시");
        Assert.Equal(["r: 둘 다시", "r: 하나"], Titles(log, Repo("r", a, b, amend)));
        Assert.Equal(["r: 하나"], Titles(log, Repo("r", a, b, amend, Line('d', 'b', 6, "reset: moving to HEAD~1"))));   // 바뀐 기록을 다시 읽는다
        Assert.Equal(["r: 합침"], Titles(log, Repo("r", a, b, amend, Line('d', 'a', 6, "reset: moving to HEAD~2"), Line('a', 'e', 5, "commit: 합침"))));
        Assert.Equal(["r: 둘", "r: 하나"], Titles(log, Repo("r", a, b, Line('c', 'c', 6, "reset: moving to HEAD"), Line('c', 'f', 5, "reset: moving to origin/main"))));
    }

    [Fact]
    public void Worktree_GoesByTheNameOfItsRepository()
    {
        var main = Repo("shop");
        var logs = Path.Combine(main, ".git", "worktrees", "fix", "logs");
        Directory.CreateDirectory(logs);
        File.WriteAllText(Path.Combine(logs, "HEAD"), Line('a', 'b', 1, "commit: 급한 고침"));
        var tree = Path.Combine(_dir, "shop_fix");
        Directory.CreateDirectory(tree);
        File.WriteAllText(Path.Combine(tree, ".git"), "gitdir: " + Path.Combine(main, ".git", "worktrees", "fix").Replace('\\', '/') + "\n");
        Assert.Equal(["shop: 급한 고침"], Titles(new(), tree));
    }

    [Fact]
    public void FoldersComeFromWhereTheWorkHappened()
    {
        var s = new TranscriptState("c.jsonl", "c-1", null);
        object Use(string name, object input) => new { type = "tool_use", id = name + input.GetHashCode(), name, input };
        TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new { type = "assistant", sessionId = "c-1", cwd = @"d:\Work\shop", timestamp = DateTime.UtcNow.ToString("O"),
            message = new { id = "m", content = new[] {
                Use("Edit", new { file_path = @"D:\Work\api\src\a.cs" }), Use("Read", new { file_path = @"D:\Work\other\b.cs" }),
                Use("Bash", new { command = "cd /e/tools && git -C \"/d/My Work/x\" status; cd ..; cd $V; cd //server/a" }),
                Use("PowerShell", new { command = @"Set-Location -LiteralPath 'D:\ps'" }), Use("Bash", new { command = @"cd C:\Users\me\Local\Temp\t" }) } } })));
        Assert.Equal([@"D:\My Work\x", @"D:\Work\api\src", @"D:\Work\shop", @"D:\ps", @"E:\tools"], s.Dirs.Order(StringComparer.Ordinal));
    }
}
