using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ClaudeOffice.Monitoring;

/// <summary>끝난 일 한 번. Order: 그 기록에서 몇 번째 지시인지(한 지시에 여러 번 멈췄으면 마지막 것만 센다). Fail: 오류로 멈춘 까닭, 잘 마쳤으면 null.</summary>
internal sealed record FinishItem(int Order, string? MessageId, DateTime Utc, string? Prompt, string? Reply, string? Fail);

internal sealed record NightItem(string Sid, string Name, string Team, long T, string? Prompt, string? Reply, string? Fail);

internal sealed record NightLog(List<NightItem> Items, bool Cut);

/// <summary>
/// 야간 당직의 아침 브리핑: 정한 시간대에 마친 일과 오류로 멈춘 일을 대화 기록에서 모은다.
/// 창을 열 때만 읽는다. 지금 사무실에 없는(표시 기간이 지난) 세션의 일도 들어가고, 앱을 껐다 켜도 빠지지 않는다.
/// </summary>
internal static partial class NightReport
{
    internal const int MaxItems = 300;
    private static readonly long[] Tails = [4L << 20, 16L << 20, 64L << 20];   // 끝에서부터 이만큼씩 넓혀 가며 시작 시각을 찾는다
    private static readonly TimeSpan Lead = TimeSpan.FromHours(1);             // 시작 전에 받은 지시의 글도 알 수 있게 조금 앞부터

    [GeneratedRegex("\"timestamp\":\"([^\"]+)\"")]
    private static partial Regex Stamp();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();

    public static NightLog Build(string root, DateTime fromUtc, DateTime toUtc)
    {
        var items = new List<NightItem>();
        bool cut = false;
        if (!Directory.Exists(root)) return new NightLog(items, cut);

        var files = new DirectoryInfo(root).EnumerateDirectories()
            .SelectMany(d => { try { return d.GetFiles("*.jsonl"); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return []; } })
            .Where(f => f.LastWriteTimeUtc >= fromUtc)
            .OrderByDescending(f => f.LastWriteTimeUtc);

        var seen = new HashSet<string>(StringComparer.Ordinal);   // 갈라져 나온 대화는 앞 기록을 그대로 베껴 갖고 있다 — 같은 답을 두 번 세지 않게
        var read = new List<TranscriptState>();
        foreach (var f in files)
        {
            try { read.Add(Read(f, fromUtc, ref cut)); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { cut = true; }
        }
        foreach (var s in read.OrderBy(s => s.OnlyCopied))   // 베끼기만 한 대화는 나중에 — 원래 직원의 일로 적히게
        {
            foreach (var x in s.Finished!.Where(x => x.Utc >= fromUtc && x.Utc <= toUtc).GroupBy(x => x.Order).Select(g => g.Last()))
            {
                if (x.MessageId != null && !seen.Add(x.MessageId)) continue;
                items.Add(new NightItem(s.Id, SnapshotBuilder.NameOf(s), SnapshotBuilder.TeamOf(s), SnapshotBuilder.Ms(x.Utc), Line(x.Prompt), Line(x.Reply), x.Fail));
            }
        }

        items.Sort((a, b) => b.T.CompareTo(a.T));
        if (items.Count > MaxItems)
        {
            items.RemoveRange(MaxItems, items.Count - MaxItems);
            cut = true;
        }
        return new NightLog(items, cut);
    }

    private static TranscriptState Read(FileInfo f, DateTime fromUtc, ref bool cut)
    {
        var s = new TranscriptState(f.FullName, Path.GetFileNameWithoutExtension(f.Name), null)
        {
            StartedUtc = f.CreationTimeUtc,
            FileWriteUtc = f.LastWriteTimeUtc,
            Finished = [],
        };
        using var fs = ChatHistory.Open(f.FullName);
        long start = StartOf(fs, fromUtc - Lead, ref cut);
        fs.Seek(start, SeekOrigin.Begin);
        using var reader = new StreamReader(fs, Encoding.UTF8);
        if (start > 0) reader.ReadLine();   // 중간에서 잘린 첫 줄은 버린다
        while (reader.ReadLine() is { } line)
        {
            if (line.Length == 0) continue;
            try { TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(line)); }
            catch (Exception ex) when (ex is JsonException or InvalidOperationException) { }   // 쓰는 중인 마지막 줄·깨진 줄
        }
        return s;
    }

    /// <summary>읽기 시작할 자리. 가장 넓게 봐도 시작 시각에 못 미치면 앞부분이 빠진 것(cut).</summary>
    private static long StartOf(FileStream fs, DateTime wantUtc, ref bool cut)
    {
        long len = fs.Length;
        foreach (var tail in Tails)
        {
            if (len <= tail) return 0;
            fs.Seek(len - tail, SeekOrigin.Begin);
            using var reader = new StreamReader(fs, Encoding.UTF8, false, 4096, leaveOpen: true);
            reader.ReadLine();
            for (int i = 0; i < 50 && reader.ReadLine() is { } line; i++)
            {
                if (Stamp().Match(line) is not { Success: true } m || !DateTimeOffset.TryParse(m.Groups[1].Value, out var t)) continue;
                if (t.UtcDateTime <= wantUtc) return len - tail;
                break;
            }
        }
        cut = true;
        return len - Tails[^1];
    }

    /// <summary>한 줄로 줄이고 비밀 키는 가린다.</summary>
    private static string? Line(string? text) =>
        string.IsNullOrWhiteSpace(text) ? null : ToolCatalog.Clip(Spaces().Replace(TranscriptParser.RedactSecrets(text)!, " ").Trim(), 200);
}
