using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ClaudeOffice.Monitoring;

internal sealed record CommitDto(long At, string Repo, string Title);

/// <summary>
/// 직원들이 일한 폴더의 git 저장소에서 최근 7일에 남긴 커밋을 읽는다(근무 일지의 "남긴 커밋").
/// git 을 실행하지 않고, 이 PC 에서 HEAD 가 움직일 때마다 git 이 적는 .git\logs\HEAD 를 본다 — 받아 온 남의 커밋은 거기에 commit 으로 적히지 않는다.
/// </summary>
internal sealed partial class CommitLog
{
    private const int MaxSend = 200, TitleMax = 120, MaxRead = 1 << 20;
    private const long CheckEveryMs = 5000, LookAgainMs = 60_000;

    private sealed record Repo(string Name, string Log);
    private readonly record struct Move(string Old, string New, long At, string Kind, string Title);

    private readonly Dictionary<string, (Repo? Repo, long At)> _where = new(StringComparer.OrdinalIgnoreCase);
    private readonly Dictionary<string, (long Len, DateTime Time, List<Move> Commits)> _read = new(StringComparer.OrdinalIgnoreCase);
    private long _next;
    private int _busy;

    /// <summary>최근 커밋(새것부터). 아직 안 봤거나 없으면 null.</summary>
    public IReadOnlyList<CommitDto>? Latest { get; private set; }

    /// <summary>가끔 뒤에서 다시 읽는다 — 끊긴 드라이브의 폴더를 보다 멈춰도 사무실은 멈추지 않는다.</summary>
    public void Refresh(IEnumerable<TranscriptState> states)
    {
        if (Environment.TickCount64 < _next || Interlocked.Exchange(ref _busy, 1) == 1) return;
        _next = Environment.TickCount64 + CheckEveryMs;
        var dirs = states.SelectMany(s => s.Dirs).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
        _ = Task.Run(() =>
        {
            try { Update(dirs, DateTime.Now); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { }
            finally { Volatile.Write(ref _busy, 0); }
        });
    }

    internal void Update(IEnumerable<string> dirs, DateTime now)
    {
        long from = new DateTimeOffset(now.Date.AddDays(-6)).ToUnixTimeSeconds();
        var repos = dirs.Select(Find).OfType<Repo>().DistinctBy(r => r.Log, StringComparer.OrdinalIgnoreCase);
        var found = repos.SelectMany(r => Read(r.Log).Where(c => c.At >= from).Select(c => (Repo: r.Name, Commit: c)))
            .DistinctBy(x => x.Commit.New).OrderByDescending(x => x.Commit.At).Take(MaxSend)
            .Select(x => new CommitDto(x.Commit.At * 1000, x.Repo, TranscriptParser.RedactSecrets(ToolCatalog.Clip(x.Commit.Title, TitleMax)) ?? "")).ToList();
        Latest = found.Count > 0 ? found : null;
    }

    private Repo? Find(string dir)
    {
        long tick = Environment.TickCount64;
        if (_where.TryGetValue(dir, out var seen) && (seen.Repo != null || tick - seen.At < LookAgainMs)) return seen.Repo;
        Repo? repo = null;
        try
        {
            for (var d = new DirectoryInfo(dir); d != null && repo == null; d = d.Parent)
            {
                var git = Path.Combine(d.FullName, ".git");
                if (Directory.Exists(git)) repo = new Repo(d.Name, Path.Combine(git, "logs", "HEAD"));
                else if (File.Exists(git) && File.ReadAllText(git).Trim() is var link && link.StartsWith("gitdir:", StringComparison.Ordinal))
                {
                    var real = Path.GetFullPath(Path.Combine(d.FullName, link[7..].Trim()));
                    // 나눠 쓰는 작업 폴더(worktree)는 원래 저장소의 이름으로
                    int at = real.IndexOf(@"\.git\worktrees\", StringComparison.OrdinalIgnoreCase);
                    repo = new Repo(at > 0 ? Path.GetFileName(real[..at]) : d.Name, Path.Combine(real, "logs", "HEAD"));
                }
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { }
        _where[dir] = (repo, tick);
        return repo;
    }

    private List<Move> Read(string log)
    {
        try
        {
            var info = new FileInfo(log);
            if (!info.Exists) return [];
            if (_read.TryGetValue(log, out var had) && had.Len == info.Length && had.Time == info.LastWriteTimeUtc) return had.Commits;
            using var fs = new FileStream(log, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            if (fs.Length > MaxRead) fs.Position = fs.Length - MaxRead;
            using var reader = new StreamReader(fs, Encoding.UTF8);
            var commits = Parse(reader.ReadToEnd());
            _read[log] = (info.Length, info.LastWriteTimeUtc, commits);
            return commits;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return []; }
    }

    /// <summary>남아 있는 커밋만: 고쳐 쓴 것(amend)은 고친 것 하나로, 되돌린 것(reset)은 뺀다. 합치기(merge)는 세지 않는다.</summary>
    private static List<Move> Parse(string text)
    {
        var all = new List<Move>();
        foreach (Match m in Line().Matches(text))
        {
            var move = new Move(m.Groups[1].Value, m.Groups[2].Value, long.Parse(m.Groups[3].Value), m.Groups[4].Value, m.Groups[5].Value.Trim());
            if (move.Kind == "commit (amend)" && all.FindLastIndex(c => c.New == move.Old) is >= 0 and var fixedAt)
            {
                move = move with { Old = all[fixedAt].Old };
                all.RemoveAt(fixedAt);
            }
            if (move.Kind == "reset")
            {
                int at = all.Count;
                for (var cur = move.Old; cur != move.New; cur = all[at].Old)
                    if ((at = at == 0 ? -1 : all.FindLastIndex(at - 1, c => c.New == cur)) < 0) break;   // 내가 쌓은 커밋을 거슬러 닿지 않으면 되돌린 것이 아니다
                if (at >= 0) all.RemoveRange(at, all.Count - at);
            }
            else if (move.Kind.StartsWith("commit", StringComparison.Ordinal)) all.Add(move);
        }
        return all.Where(c => c.Kind != "commit (merge)").ToList();
    }

    [GeneratedRegex(@"^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) .*?> (\d{1,12}) [+-]\d{4}\t(commit(?: \([a-z-]+\))?|reset): ?(.*)$", RegexOptions.Multiline)]
    private static partial Regex Line();

    // cd "D:\a b" · git -C /d/a · Set-Location 'D:\a'
    [GeneratedRegex("""(?:\bcd|\bpushd|\bgit -C|\bSet-Location(?: -(?:Literal)?Path)?)\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|"']+))""", RegexOptions.IgnoreCase)]
    private static partial Regex MovesTo();

    /// <summary>기록 한 줄에서 직원이 일한 폴더: 작업 폴더, 고친 파일의 폴더, 명령에서 옮겨 간 폴더.</summary>
    public static IEnumerable<string> DirsOf(JsonElement r)
    {
        if (Folder(ToolCatalog.Str(r, "cwd")) is { } cwd) yield return cwd;
        if (!r.TryGetProperty("message", out var msg) || msg.ValueKind != JsonValueKind.Object
            || !msg.TryGetProperty("content", out var content) || content.ValueKind != JsonValueKind.Array) yield break;
        foreach (var b in content.EnumerateArray())
        {
            if (b.ValueKind != JsonValueKind.Object || ToolCatalog.Str(b, "type") != "tool_use" || !b.TryGetProperty("input", out var input) || input.ValueKind != JsonValueKind.Object) continue;
            var tool = ToolCatalog.Str(b, "name") ?? "";
            if (ToolCatalog.IsEditTool(tool))
            {
                var file = Folder(ToolCatalog.Str(input, "file_path"));
                if (file?.LastIndexOf('\\') is > 1 and var cut) yield return file[..cut];
            }
            else if (tool is "Bash" or "PowerShell" && ToolCatalog.Str(input, "command") is { } command)
                foreach (Match m in MovesTo().Matches(command))
                    if (Folder(m.Groups[1].Value + m.Groups[2].Value + m.Groups[3].Value) is { } dir) yield return dir;
        }
    }

    /// <summary>드라이브로 시작하는 경로만 같은 모양으로(/d/a → D:\a). 임시 폴더와 네트워크 경로는 뺀다.</summary>
    private static string? Folder(string? path)
    {
        if (path is not { Length: > 2 }) return null;
        if (path[0] == '/' && char.IsAsciiLetter(path[1]) && path[2] == '/') path = path[1] + ":" + path[2..];
        if (!char.IsAsciiLetter(path[0]) || path[1] != ':' || path[2] is not ('/' or '\\')) return null;
        path = char.ToUpperInvariant(path[0]) + path[1..].Replace('/', '\\').TrimEnd('\\');
        return path.Contains(@"\Local\Temp\", StringComparison.OrdinalIgnoreCase) ? null : path;
    }
}
