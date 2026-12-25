using System.IO;
using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>같은 저장소의 직원은 한 팀, 열기만 한 사이드 채팅은 직원이 아니다.</summary>
public sealed class TeamTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "co-team-" + Guid.NewGuid().ToString("N"));
    public void Dispose() { try { Directory.Delete(_dir, true); } catch (IOException) { } }
    private string Dir(params string[] p) { var d = Path.Combine([_dir, .. p]); Directory.CreateDirectory(d); return d; }

    private static readonly DateTime Start = DateTime.UtcNow.AddMinutes(-30);
    private static string Line(string type, double min, string sid, string text, string cwd = @"C:\Projects\acme\shop") => JsonSerializer.Serialize(new { type, sessionId = sid, cwd, timestamp = Start.AddMinutes(min).ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),
        message = type == "user" ? (object)new { role = "user", content = text } : new { id = "m" + min, role = "assistant", model = "claude-opus-5-6", stop_reason = "end_turn", content = new object[] { new { type = "text", text } } } });
    private static string Named(string sid, string name) => JsonSerializer.Serialize(new { type = "custom-title", customTitle = name, sessionId = sid });
    private static TranscriptState Read(string id, params string[] lines)
    {
        var s = new TranscriptState(id + ".jsonl", id, null);
        foreach (var l in lines)
        {
            TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(l));
        }
        return s;
    }
    private static JsonElement[] See(params TranscriptState[] s) =>
        JsonDocument.Parse(SnapshotBuilder.Build(s, Start.AddMinutes(20), TimeSpan.FromDays(3))).RootElement.GetProperty("sessions").EnumerateArray().ToArray();
    private static string Team(string cwd) => See(Read("t-1", Line("user", 0, "t-1", "해 줘", cwd)))[0].GetProperty("team").GetString()!;

    [Fact]
    public void SameRepository_IsOneTeam_WhereverTheyWork()
    {
        Dir("acme", "shop", ".git");
        var tree = Dir("shop-fix");
        File.WriteAllText(Path.Combine(tree, ".git"), "gitdir: " + Path.Combine(_dir, "acme", "shop", ".git", "worktrees", "shop-fix").Replace('\\', '/') + "\n");
        foreach (var cwd in new[] { Dir("acme", "shop"), Dir("acme", "shop", "web", "src"), Dir("acme", "shop", "api").Replace('\\', '/'), tree, Path.Combine(_dir, "acme", "shop", "지운 폴더") })
            Assert.Equal("acme/shop", Team(cwd));
        Assert.Equal("notes/today", Team(Dir("notes", "today")));                 // 저장소가 아니면 전처럼
        Assert.Equal("acme/none", Team(@"C:\Projects\acme\none"));
        Assert.Equal("share/shop", Team(@"\\server\share\shop"));
    }

    [Fact]
    public void WholeHomeFolderAsARepository_DoesNotMakeEveryoneOneTeam()
    {
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        Assert.Equal(home, RepoRoot.TeamDir(home), ignoreCase: true);
        Assert.Equal("C:\\", RepoRoot.TeamDir("C:\\"));
    }

    private static readonly string[] Old = [Line("user", 0, "p-1", "결제 고쳐줘"), Line("assistant", 1, "p-1", "고쳤어요")];
    private static string[] Ids(params TranscriptState[] s) => See(s).Select(x => x.GetProperty("id").GetString()!).ToArray();

    [Fact]
    public void SideChat_OnlyOpened_IsNotAnotherEmployee()
    {
        var parent = Read("p-1", Old);
        Assert.Equal(["p-1"], Ids(parent, Read("s-1", [.. Old, Named("s-1", "사이드 채팅")])));
        Assert.Equal(["p-1", "s-1"], Ids(parent, Read("s-1", [.. Old, Named("s-1", "사이드 채팅"), Line("user", 2, "s-1", "이건 왜 그래?")])).Order());
        Assert.Equal(["p-1", "s-1"], Ids(parent, Read("s-1", [.. Old, Line("assistant", 3, "s-1", "그건")])).Order());
        Assert.Equal(["s-1"], Ids(Read("s-1", [.. Old, Named("s-1", "사이드 채팅")])));   // 원래 직원이 사무실에 없으면 그대로 보인다
    }

    [Fact]
    public void NightReport_GivesTheWorkToTheOriginalEmployee()
    {
        var dir = Dir("projects", "shop");
        File.WriteAllLines(Path.Combine(dir, "p-1.jsonl"), [.. Old, Named("p-1", "결제 연동")]);
        File.WriteAllLines(Path.Combine(dir, "s-1.jsonl"), [.. Old, Named("s-1", "사이드 채팅")]);
        File.SetLastWriteTimeUtc(Path.Combine(dir, "p-1.jsonl"), DateTime.UtcNow.AddMinutes(-5));   // 베낀 쪽이 더 새 파일
        Assert.Equal("결제 연동", Assert.Single(NightReport.Build(Path.Combine(_dir, "projects"), Start.AddMinutes(-1), DateTime.UtcNow).Items).Name);
    }
}
