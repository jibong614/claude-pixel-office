using System.Buffers;
using System.IO;
using System.Text;
using System.Text.Json;

namespace ClaudeOffice.Monitoring;

/// <summary>찾은 말 하나. Pos: 기록 파일에서 그 줄이 시작하는 자리(앞뒤 대화를 다시 읽을 때 쓴다).</summary>
internal sealed record ChatHit(long T, string Who, string Text, long Pos);

/// <summary>한 대화에서 찾은 것. Hits 는 최근 것부터 MaxHits 개까지, Total 은 찾은 전체 수.</summary>
internal sealed record ChatFound(string Id, string? Name, string? Folder, long Last, int Total, List<ChatHit> Hits);

/// <summary>
/// 모든 대화(사무실에 없는 지난 대화까지)에서 지시와 답변을 찾는다. 기록은 다 합쳐 GB 단위라, 줄마다 해석하지 않고
/// 글자가 들어 있는 줄만 해석한다. 읽기만 하고, 결과는 PC 화면에만 보낸다(휴대폰에는 올리지 않는다).
/// </summary>
internal static class ChatSearch
{
    internal const int MaxHits = 20, MaxFiles = 60;
    private const int MaxLine = 64 * 1024 * 1024;
    private static readonly byte[] Message = "\"message\""u8.ToArray(), Between = "\"queued_command\""u8.ToArray(), ToolResult = "\"tool_use_id\""u8.ToArray(),
        CustomTitle = "\"customTitle\""u8.ToArray(), AiTitle = "\"aiTitle\""u8.ToArray();

    public static List<ChatFound> Find(string root, string query, CancellationToken ct = default)
    {
        query = query.Trim();
        if (query.Length < 2 || !Directory.Exists(root)) return [];
        var files = new DirectoryInfo(root).EnumerateDirectories().SelectMany(TopFiles).OrderByDescending(f => f.LastWriteTimeUtc).ToList();
        var found = new List<ChatFound>();
        Parallel.ForEach(files, new ParallelOptions { MaxDegreeOfParallelism = Math.Clamp(Environment.ProcessorCount / 2, 1, 4), CancellationToken = ct }, f =>
        {
            try
            {
                if (FindIn(f.FullName, query, ct) is { } r) lock (found) found.Add(r);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }   // 그 사이 지워진 기록
        });
        return found.OrderByDescending(f => f.Last).Take(MaxFiles).ToList();
    }

    internal static IEnumerable<FileInfo> TopFiles(DirectoryInfo dir)
    {
        try { return dir.GetFiles("*.jsonl"); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return []; }
    }

    internal static ChatFound? FindIn(string path, string query, CancellationToken ct = default)
    {
        // 기록 속 글자는 JSON 문자열이라 따옴표와 역슬래시 앞에 \ 가 붙어 있다
        var inJson = query.Replace("\\", "\\\\").Replace("\"", "\\\"");
        string? custom = null, ai = null, folder = null;
        int total = 0;
        var hits = new Queue<ChatHit>();
        ReadLines(path, (line, pos) =>
        {
            if (line.IndexOf(Message) < 0 && line.IndexOf(Between) < 0)
            {
                if (line.IndexOf(CustomTitle) >= 0) custom = Title(line, "customTitle") ?? custom;
                else if (line.IndexOf(AiTitle) >= 0) ai = Title(line, "aiTitle") ?? ai;
                return;
            }
            if (line.IndexOf(ToolResult) >= 0) return;   // 도구 결과(파일 내용·명령 출력)는 대화가 아니다
            if (Match(line, inJson) is not { } text) return;
            foreach (var it in ChatHistory.ParseLine(text))
            {
                if (it.Who is "work" or "note") continue;
                int at = it.Text.IndexOf(query, StringComparison.OrdinalIgnoreCase);
                if (at < 0) continue;
                total++;
                hits.Enqueue(new ChatHit(it.T, it.Who, Snippet(it.Text, at, query.Length), pos));
                if (hits.Count > MaxHits) hits.Dequeue();
                folder = Cwd(text) ?? folder;
            }
        }, ct);
        if (total == 0) return null;
        var list = hits.Reverse().ToList();
        return new ChatFound(Path.GetFileNameWithoutExtension(path), custom ?? ai, folder, list[0].T, total, list);
    }

    /// <summary>줄에 찾는 말이 있으면 그 줄의 글. \uXXXX 로 적힌 줄은 바로 견줄 수 없어 해석해 보게 넘긴다.</summary>
    private static string? Match(ReadOnlySpan<byte> line, string inJson)
    {
        var buf = ArrayPool<char>.Shared.Rent(line.Length);
        try
        {
            ReadOnlySpan<char> s = buf.AsSpan(0, Encoding.UTF8.GetChars(line, buf));
            return s.Contains(inJson, StringComparison.OrdinalIgnoreCase) || s.Contains("\\u", StringComparison.Ordinal) ? s.ToString() : null;
        }
        finally { ArrayPool<char>.Shared.Return(buf); }
    }

    internal static string Snippet(string text, int at, int len)
    {
        int from = Math.Max(0, at - 50), to = Math.Min(text.Length, at + len + 130);
        if (from > 0 && char.IsLowSurrogate(text[from])) from--;
        if (to < text.Length && char.IsLowSurrogate(text[to])) to++;
        var s = string.Join(' ', text[from..to].Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        return (from > 0 ? "…" : "") + s + (to < text.Length ? "…" : "");
    }

    private static string? Title(ReadOnlySpan<byte> line, string key)
    {
        try
        {
            var r = new Utf8JsonReader(line);
            using var doc = JsonDocument.ParseValue(ref r);
            return ToolCatalog.Str(doc.RootElement, key) is { Length: > 0 } t ? ToolCatalog.Clip(t, 60) : null;
        }
        catch (JsonException) { return null; }
    }

    private static string? Cwd(string line)
    {
        using var doc = JsonDocument.Parse(line);
        return ToolCatalog.Str(doc.RootElement, "cwd");
    }

    internal delegate void LineReader(ReadOnlySpan<byte> line, long pos);

    /// <summary>파일을 앞에서부터 한 줄씩(줄이 시작하는 자리와 함께). 터무니없이 긴 줄은 건너뛴다.</summary>
    internal static void ReadLines(string path, LineReader onLine, CancellationToken ct, long from = 0)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1, FileOptions.SequentialScan);
        var buf = new byte[1 << 20];
        int have = 0;
        long pos = fs.Seek(from, SeekOrigin.Begin);   // buf[0] 의 파일 속 자리
        bool skip = false;  // 너무 긴 줄의 나머지
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            int n = fs.Read(buf, have, buf.Length - have);
            if (n == 0) break;
            int scan = have, start = 0;
            have += n;
            while (buf.AsSpan(scan, have - scan).IndexOf((byte)'\n') is var nl and >= 0)
            {
                int end = scan + nl;
                if (!skip && end > start) onLine(buf.AsSpan(start, end - start), pos + start);
                skip = false;
                start = scan = end + 1;
            }
            if (start > 0)
            {
                Buffer.BlockCopy(buf, start, buf, 0, have - start);
                have -= start;
                pos += start;
            }
            else if (have == buf.Length)
            {
                if (buf.Length < MaxLine) Array.Resize(ref buf, buf.Length * 2);
                else { skip = true; pos += have; have = 0; }
            }
        }
        if (!skip && have > 0) onLine(buf.AsSpan(0, have), pos);
    }
}
