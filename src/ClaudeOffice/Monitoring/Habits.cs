using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace ClaudeOffice.Monitoring;

/// <summary>
/// 최근 한 달에 되풀이해 친 짧은 지시를 대화 기록에서 찾는다(데이터 폴더 habits.json) — ⭐ 자주 쓰는 지시에 저절로 보여 준다.
/// 되풀이하지 않은 말은 글자로 적지 않는다: 말마다 해시와 날짜별 횟수만 두고, <see cref="Min"/>번째부터 글을 남긴다.
/// 장부(YearLedger)처럼 파일마다 읽은 자리를 기억해 늘어난 만큼만 읽고, 갈라져 나온 대화가 베낀 줄은 원래 번호로 걸러 한 번만 센다.
/// </summary>
internal sealed partial class Habits(string path)
{
    private const int Days = 30, Min = 3, Show = 5, MaxLen = 60, MaxLine = 200_000;
    private static readonly JsonSerializerOptions Json = new() { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingDefault };

    internal sealed class Say
    {
        public Dictionary<string, int> D { get; set; } = [];
        public string? T { get; set; }
    }

    internal sealed class Book
    {
        public Dictionary<string, long> Files { get; set; } = [];
        public Dictionary<string, DateTime> Last { get; set; } = [];   // 대화 ID → 센 시각
        public Dictionary<string, Say> Says { get; set; } = [];
    }

    private readonly object _lock = new();
    private Book? _book;

    /// <summary>자주 친 순서대로. 기록을 아직 읽지 않았으면 null.</summary>
    public IReadOnlyList<string>? Top { get; private set; }

    /// <summary>저장해 둔 것만 꺼낸다 — 앱을 켜자마자 보이도록.</summary>
    public void Preload()
    {
        lock (_lock)
        {
            _book ??= Load();
            if (_book.Files.Count > 0) Top = TopOf(_book);
        }
    }

    public void Update(string root, CancellationToken ct = default)
    {
        lock (_lock)
        {
            var book = _book ??= Load();
            if (!Directory.Exists(root)) return;
            var since = DateTime.UtcNow.AddDays(-Days);
            var files = new DirectoryInfo(root).EnumerateDirectories().SelectMany(ChatSearch.TopFiles).Where(f => f.LastWriteTimeUtc > since).OrderBy(f => f.CreationTimeUtc).ToList();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            bool changed = false;
            foreach (var f in files)
            {
                ct.ThrowIfCancellationRequested();
                var name = Path.GetFileNameWithoutExtension(f.Name);
                long from = book.Files.GetValueOrDefault(name);
                try
                {
                    if (f.Length - from is 0 or 1) continue;
                    if (f.Length < from) from = 0;
                    book.Files[name] = Read(book, seen, f.FullName, name, from, since, ct);
                    changed = true;
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
            }
            var alive = files.Select(f => Path.GetFileNameWithoutExtension(f.Name)).ToHashSet(StringComparer.Ordinal);
            foreach (var gone in book.Files.Keys.Where(k => !alive.Contains(k)).ToList()) book.Files.Remove(gone);
            changed |= Forget(book, since);
            if (changed) Save(book);
            Top = TopOf(book);
        }
    }

    private static long Read(Book book, HashSet<string> seen, string path, string name, long from, DateTime since, CancellationToken ct)
    {
        long next = from;
        var floor = new Dictionary<string, DateTime>(StringComparer.Ordinal);
        ChatSearch.ReadLines(path, (line, pos) =>
        {
            if (line[^1] != (byte)'}') return;   // 덜 써진 마지막 줄은 다음에 다시
            next = pos + line.Length;
            if (line.Length > MaxLine || line.IndexOf("\"user\""u8) < 0 && line.IndexOf("\"queued_command\""u8) < 0 || line.IndexOf("\"tool_result\""u8) >= 0) return;
            try
            {
                using var doc = JsonDocument.Parse(line.ToArray());
                Count(doc.RootElement);
            }
            catch (Exception ex) when (ex is JsonException or InvalidOperationException) { }
        }, ct, from);
        return next;

        void Count(JsonElement r)
        {
            if (ToolCatalog.Str(r, "type") is not ("user" or "attachment") || ToolCatalog.Bool(r, "isSidechain") || TranscriptParser.Time(r) is not { } ts || ts < since || !YearLedger.IsPrompt(r)) return;
            var sid = ToolCatalog.Str(r, "sessionId") ?? name;
            if (!floor.TryGetValue(sid, out var done)) floor[sid] = done = book.Last.GetValueOrDefault(sid);
            if (ts <= done || ToolCatalog.Str(r, "uuid") is { } uuid && !seen.Add(uuid)) return;
            if (ts > book.Last.GetValueOrDefault(sid)) book.Last[sid] = ts;

            if (TextOf(r) is not { } text || Key(text) is not { } key) return;
            if (!book.Says.TryGetValue(key, out var say)) book.Says[key] = say = new Say();
            var day = ts.ToLocalTime().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            say.D[day] = say.D.GetValueOrDefault(day) + 1;
            if (say.D.Values.Sum() >= Min) say.T = text;   // 띄어쓰기가 달라도 같은 말 — 마지막에 친 모양으로
        }
    }

    private static string? TextOf(JsonElement r)
    {
        if (TranscriptParser.Between(r) is { } said) return TranscriptParser.CleanPromptLines(said);
        var c = r.GetProperty("message").GetProperty("content");
        var raw = c.ValueKind == JsonValueKind.String ? c.GetString()
            : string.Join("\n", c.EnumerateArray().Where(b => ToolCatalog.Str(b, "type") == "text").Select(b => ToolCatalog.Str(b, "text")));
        return raw is null ? null : Remote.RemoteHub.ExtractInstruction(raw) ?? TranscriptParser.CleanPromptLines(raw);
    }

    /// <summary>다시 시킬 만한 짧은 말이면 띄어쓰기·끝 문장부호를 뺀 것의 해시, 아니면 null.</summary>
    internal static string? Key(string text)
    {
        if (text.Length > MaxLen || text.Contains('\n') || text[0] is '/' or '[' or '<' || text == "Tool loaded."   // Claude Code 가 스스로 넣는 글
            || Report().IsMatch(text) || TranscriptParser.RedactSecrets(text) != text) return null;
        var bare = Gaps().Replace(text, "").TrimEnd('.', '!', '~', '?').ToLowerInvariant();
        return bare.Length < 3 ? null : Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(bare)), 0, 12);
    }

    [GeneratedRegex(@"\s+")] private static partial Regex Gaps();
    [GeneratedRegex(@"(?:했어|했어요|했습니다|됐어|됐어요|나중에)[.!~]*$")] private static partial Regex Report();   // 시키는 말이 아니라 알려 주는 말

    private static List<string> TopOf(Book book) => book.Says.Values.Where(s => s.T != null)
        .OrderByDescending(s => s.D.Values.Sum()).ThenByDescending(s => s.D.Keys.Max(StringComparer.Ordinal), StringComparer.Ordinal).Take(Show * 3).Select(s => s.T!).ToList();

    /// <summary>한 달이 지난 횟수를 지운다. 그래서 <see cref="Min"/>번이 안 되면 글도 지운다.</summary>
    private static bool Forget(Book book, DateTime since)
    {
        var old = since.ToLocalTime().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        bool any = false;
        foreach (var (key, s) in book.Says.ToList())
        {
            foreach (var d in s.D.Keys.Where(d => string.CompareOrdinal(d, old) < 0).ToList()) { s.D.Remove(d); any = true; }
            if (s.D.Count == 0) book.Says.Remove(key);
            else if (s.D.Values.Sum() < Min) s.T = null;
        }
        foreach (var (sid, t) in book.Last.ToList()) if (t < since) { book.Last.Remove(sid); any = true; }
        return any;
    }

    private Book Load()
    {
        try
        {
            if (File.Exists(path) && JsonSerializer.Deserialize<Book>(File.ReadAllText(path, Encoding.UTF8), Json) is { Files: not null, Last: not null, Says: not null } b
                && b.Says.Values.All(s => s?.D is { Count: > 0 })) return b;
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException) { }   // 기록에서 다시 만들면 된다
        return new Book();
    }

    private void Save(Book book)
    {
        try
        {
            File.WriteAllText(path + ".tmp", JsonSerializer.Serialize(book, Json), new UTF8Encoding(false));
            File.Move(path + ".tmp", path, overwrite: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }
}
