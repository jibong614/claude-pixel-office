using System.Collections.Concurrent;
using System.IO;

namespace ClaudeOffice.Monitoring;

/// <summary>폴더가 들어 있는 git 저장소를 찾는다(git 을 실행하지 않는다). 나눠 쓰는 작업 폴더(worktree)는 원래 저장소로.</summary>
internal static class RepoRoot
{
    internal sealed record Repo(string Root, string Log);
    private const long LookAgainMs = 60_000;
    private static readonly ConcurrentDictionary<string, (Repo? Repo, long At)> Seen = new(StringComparer.OrdinalIgnoreCase);

    public static Repo? Find(string dir)
    {
        long tick = Environment.TickCount64;
        if (Seen.TryGetValue(dir, out var seen) && (seen.Repo != null || tick - seen.At < LookAgainMs)) return seen.Repo;
        Repo? repo = null;
        try
        {
            for (var d = new DirectoryInfo(dir); d != null && repo == null; d = d.Parent)
            {
                var git = Path.Combine(d.FullName, ".git");
                if (Directory.Exists(git)) repo = new Repo(d.FullName, Path.Combine(git, "logs", "HEAD"));
                else if (File.Exists(git) && File.ReadAllText(git).Trim() is var link && link.StartsWith("gitdir:", StringComparison.Ordinal))
                {
                    var real = Path.GetFullPath(Path.Combine(d.FullName, link[7..].Trim()));
                    int at = real.IndexOf(@"\.git\worktrees\", StringComparison.OrdinalIgnoreCase);
                    repo = new Repo(at > 0 ? real[..at] : d.FullName, Path.Combine(real, "logs", "HEAD"));
                }
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException or System.Security.SecurityException) { }
        Seen[dir] = (repo, tick);
        return repo;
    }

    /// <summary>
    /// 팀으로 묶을 폴더: 저장소의 맨 위, 저장소가 아니면 그 폴더 그대로. 스냅샷을 만들 때마다 부르므로 네트워크 폴더는 들여다보지 않고(끊겨 있으면 멈춘다),
    /// 사용자 폴더나 드라이브 전체가 저장소인 PC 에서는 모두 한 팀이 되지 않게 무시한다.
    /// </summary>
    public static string TeamDir(string cwd)
    {
        try
        {
            if (cwd.Length < 3 || !char.IsAsciiLetter(cwd[0]) || cwd[1] != ':' || new DriveInfo(cwd[..1]).DriveType is not (DriveType.Fixed or DriveType.Removable)) return cwd;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException) { return cwd; }
        if (Find(cwd)?.Root is not { } root || Path.GetPathRoot(root) == root) return cwd;
        var home = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        return home.Length > 0 && (home + '\\').StartsWith(root.TrimEnd('\\') + '\\', StringComparison.OrdinalIgnoreCase) ? cwd : root;
    }
}
