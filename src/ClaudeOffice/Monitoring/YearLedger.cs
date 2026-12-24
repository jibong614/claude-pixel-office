using System.Globalization;
using System.IO;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace ClaudeOffice.Monitoring;

/// <summary>하루치 합계. Work: 일한 시간(ms), Night: 밤 10시~아침 6시에 한 지시, Out: Claude 가 쓴 토큰.</summary>
internal sealed record YearDay(string Date, long Work, int Prompts, int Night, int Tools, long Out);

/// <summary>Talks: 해마다 지시가 있었던 대화의 수.</summary>
internal sealed record YearSum(List<YearDay> Days, Dictionary<string, int> Talks);

/// <summary>한 직원이 지금까지 쌓은 것(장부에 남은 모든 날). 레벨과 업적에 쓴다.</summary>
internal sealed record CareerDto(long Work, int Prompts, int Night, int Tools);

/// <summary>연속 출근. Count: 지금 이어지는 날 수(끊겼으면 0), Best: 가장 길었던 것, Last: 마지막으로 일을 시킨 날.</summary>
internal sealed record StreakDto(int Count, int Best, string? Last);

/// <summary>
/// 연말 결산과 직원 레벨에 쓰는 날짜별 장부(데이터 폴더 year.json). Claude Code 는 오래된 대화 기록을 지우므로, 지워지기 전에 숫자만 적어 둔다.
/// 대화 내용·이름·폴더는 적지 않는다. 기록 파일마다 읽은 자리를 기억해 다음에는 늘어난 만큼만 읽는다.
///
/// 갈라져 나온 대화(resume·fork)의 파일은 앞 대화를 통째로 베껴 갖고 있다. 베낀 줄에는 원래 대화의 sessionId 가 남아 있으므로,
/// 파일이 아니라 그 번호별로 센다 — 이미 센 시각까지의 줄은 어느 파일에서 나오든 건너뛴다.
/// </summary>
internal sealed class YearLedger(string path)
{
    private const int KeepDays = 800;
    private static readonly TimeSpan MaxGap = TimeSpan.FromMinutes(30);   // 근무 일지(DayStats)와 같은 기준
    private static readonly JsonSerializerOptions Json = new() { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingDefault };

    internal sealed class Day
    {
        public long W { get; set; }
        public int P { get; set; }
        public int N { get; set; }
        public int T { get; set; }
        public long O { get; set; }
    }

    internal sealed class Talk
    {
        public DateTime Last { get; set; }
        public Dictionary<string, Day> D { get; set; } = [];
    }

    internal sealed class Book
    {
        public Dictionary<string, long> Files { get; set; } = [];   // 기록 파일 이름 → 읽은 자리
        public Dictionary<string, Talk> Talks { get; set; } = [];
    }

    private readonly object _lock = new();
    private Book? _book;
    private volatile IReadOnlyDictionary<string, CareerDto> _careers = new Dictionary<string, CareerDto>();

    /// <summary>직원(대화 ID)별 누적. 마지막으로 장부를 고친 때의 것.</summary>
    public IReadOnlyDictionary<string, CareerDto> Careers => _careers;

    /// <summary>기록 폴더를 읽지 않고 저장해 둔 장부에서 누적만 꺼낸다 — 앱을 켜자마자 레벨이 맞게 보이도록.</summary>
    public void Preload()
    {
        lock (_lock)
        {
            _book ??= Load();
            if (_book.Talks.Count > 0) Publish(_book);   // 처음 켠 PC: 아직 안 세었을 뿐인데 "출근 없음"으로 보이지 않게
        }
    }

    /// <summary>연속 출근. 아직 장부를 읽지 않았으면 null.</summary>
    public StreakDto? Streak { get; private set; }

    private void Publish(Book book)
    {
        _careers = CareersOf(book);
        Streak = StreakOf(book.Talks.Values.SelectMany(t => t.D).Where(d => d.Value.P > 0).Select(d => d.Key), DateTime.Now);
    }

    /// <summary>일을 시킨 날이 며칠 이어졌는지. 토·일은 쉬어도 끊기지 않고, 일했으면 하루로 센다. 오늘은 아직 안 시켰어도 끊긴 것이 아니다.</summary>
    internal static StreakDto StreakOf(IEnumerable<string> dates, DateTime today)
    {
        int run = 0, best = 0;
        DateTime? last = null;
        foreach (var key in dates.Distinct().Order(StringComparer.Ordinal))
        {
            if (!DateTime.TryParseExact(key, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d)) continue;
            run = last is { } l && Joined(l, d) ? run + 1 : 1;
            best = Math.Max(best, run);
            last = d;
        }
        return new StreakDto(last is { } z && Joined(z, today.Date) ? run : 0, best, last?.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture));

        static bool Joined(DateTime a, DateTime b)
        {
            for (var d = a.AddDays(1); d < b; d = d.AddDays(1))
                if (d.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday)) return false;
            return true;
        }
    }

    private static Dictionary<string, CareerDto> CareersOf(Book book) => book.Talks.ToDictionary(t => t.Key,
        t => new CareerDto(t.Value.D.Values.Sum(d => d.W), t.Value.D.Values.Sum(d => d.P), t.Value.D.Values.Sum(d => d.N), t.Value.D.Values.Sum(d => d.T)),
        StringComparer.OrdinalIgnoreCase);

    /// <summary>기록 폴더에서 새로 늘어난 것을 장부에 더하고 날짜별 합계를 돌려준다. 처음에는 GB 단위를 읽어 몇 초 걸리므로 화면 스레드에서 부르지 말 것.</summary>
    public YearSum Update(string root, CancellationToken ct = default)
    {
        lock (_lock)
        {
            var book = _book ??= Load();
            bool changed = false;
            if (Directory.Exists(root))
            {
                var files = new DirectoryInfo(root).EnumerateDirectories().SelectMany(ChatSearch.TopFiles).OrderBy(f => f.CreationTimeUtc).ToList();
                var seen = new HashSet<string>(StringComparer.Ordinal);   // 드물게 sessionId 까지 바꿔 베낀 줄이 있다 — 같이 읽는 파일 사이에서는 줄 번호(uuid)로도 거른다
                foreach (var f in files)
                {
                    ct.ThrowIfCancellationRequested();
                    var name = Path.GetFileNameWithoutExtension(f.Name);
                    long from = book.Files.GetValueOrDefault(name);
                    try
                    {
                        if (f.Length - from is 0 or 1) continue;   // 1: 마지막 줄바꿈만 남음
                        if (f.Length < from) from = 0;   // 통째로 다시 써진 파일 — 이미 센 시각까지는 어차피 건너뛴다
                        book.Files[name] = Read(book, seen, f.FullName, name, from, ct);
                        changed = true;
                    }
                    catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }   // 그 사이 지워졌거나 잠깐 못 여는 파일은 다음에
                }
                var alive = files.Select(f => Path.GetFileNameWithoutExtension(f.Name)).ToHashSet(StringComparer.Ordinal);
                foreach (var gone in book.Files.Keys.Where(k => !alive.Contains(k)).ToList()) book.Files.Remove(gone);
            }
            if (changed) Save(book);
            Publish(book);
            return Sum(book);
        }
    }

    /// <summary>한 파일에서 늘어난 줄을 센다. 다음에 읽을 자리를 돌려준다(쓰는 중이라 덜 써진 마지막 줄은 다음에 다시).</summary>
    private static long Read(Book book, HashSet<string> seen, string path, string name, long from, CancellationToken ct)
    {
        long next = from;
        var floor = new Dictionary<string, DateTime>(StringComparer.Ordinal);   // 이번에 읽기 전까지 센 시각
        string? mid = null;
        long midOut = 0;
        Day? midDay = null;
        ChatSearch.ReadLines(path, (line, pos) =>
        {
            if (line.IndexOf("\"message\""u8) < 0 && line.IndexOf("\"queued_command\""u8) < 0)
            {
                if (line[^1] == (byte)'}') next = pos + line.Length;   // 덜 써진 줄이면 다음에 처음부터 다시
                return;
            }
            try
            {
                using var doc = JsonDocument.Parse(line.ToArray());
                next = pos + line.Length;
                Count(doc.RootElement);
            }
            catch (JsonException) { }
            catch (InvalidOperationException) { next = pos + line.Length; }
        }, ct, from);
        return next;

        void Count(JsonElement r)
        {
            if (r.ValueKind != JsonValueKind.Object || ToolCatalog.Bool(r, "isSidechain")) return;
            var type = TranscriptParser.Between(r) != null ? "user" : ToolCatalog.Str(r, "type");
            if (type is not ("user" or "assistant") || TranscriptParser.Time(r) is not { } ts) return;

            var sid = ToolCatalog.Str(r, "sessionId") ?? name;
            if (!book.Talks.TryGetValue(sid, out var talk)) book.Talks[sid] = talk = new Talk();
            if (!floor.TryGetValue(sid, out var done)) floor[sid] = done = talk.Last;
            if (ts <= done || ToolCatalog.Str(r, "uuid") is { } uuid && !seen.Add(uuid)) return;

            var local = ts.ToLocalTime();
            var key = local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            if (!talk.D.TryGetValue(key, out var day)) talk.D[key] = day = new Day();

            bool prompt = type == "user" && IsPrompt(r);
            if (prompt)
            {
                day.P++;
                if (local.Hour is >= 22 or < 6) day.N++;
            }
            else if (talk.Last != default && ts > talk.Last && ts - talk.Last <= MaxGap)
                day.W += (long)(ts - talk.Last).TotalMilliseconds;
            if (ts > talk.Last) talk.Last = ts;

            if (type != "assistant" || !r.TryGetProperty("message", out var msg) || msg.ValueKind != JsonValueKind.Object) return;
            if (msg.TryGetProperty("content", out var content) && content.ValueKind == JsonValueKind.Array)
                foreach (var b in content.EnumerateArray())
                    if (ToolCatalog.Str(b, "type") == "tool_use") day.T++;
            if (ToolCatalog.Str(msg, "id") is { } id && msg.TryGetProperty("usage", out var u) && u.ValueKind == JsonValueKind.Object)
            {
                // 한 답변이 여러 줄로 나뉘어 같은 usage 가 되풀이된다 — 마지막 값만 남긴다
                long tokens = ToolCatalog.Num(u, "output_tokens");
                if (id == mid && midDay != null) midDay.O -= midOut;
                day.O += tokens;
                (mid, midOut, midDay) = (id, tokens, day);
            }
        }
    }

    /// <summary>사람이 한 지시(PC 에서 친 것과 휴대폰 지시). 시스템 알림·도구 결과·중단 표시는 세지 않는다. 근무 일지(DayStats)도 이것으로 센다.</summary>
    internal static bool IsPrompt(JsonElement r)
    {
        if (TranscriptParser.Between(r) != null) return true;   // 일하는 중에 끼워 넣은 말
        if (ToolCatalog.Bool(r, "isMeta") || ToolCatalog.Bool(r, "isCompactSummary")
            || !r.TryGetProperty("message", out var msg) || msg.ValueKind != JsonValueKind.Object || !msg.TryGetProperty("content", out var c)) return false;
        if (c.ValueKind == JsonValueKind.String) return Said(c.GetString());
        return c.ValueKind == JsonValueKind.Array && c.EnumerateArray().Any(b => ToolCatalog.Str(b, "type") == "text" && Said(ToolCatalog.Str(b, "text")));

        static bool Said(string? raw) => !string.IsNullOrWhiteSpace(raw)
            && !raw.TrimStart().StartsWith("[Request interrupted", StringComparison.Ordinal)
            && (Remote.RemoteHub.ExtractInstruction(raw) != null || TranscriptParser.CleanPromptLines(raw) != null);
    }

    private static YearSum Sum(Book book)
    {
        var days = new SortedDictionary<string, YearDay>(StringComparer.Ordinal);
        var talks = new Dictionary<string, int>();
        foreach (var t in book.Talks.Values)
        {
            foreach (var (k, d) in t.D)
            {
                var x = days.GetValueOrDefault(k) ?? new YearDay(k, 0, 0, 0, 0, 0);
                days[k] = new YearDay(k, x.Work + d.W, x.Prompts + d.P, x.Night + d.N, x.Tools + d.T, x.Out + d.O);
            }
            foreach (var y in t.D.Where(x => x.Value.P > 0).Select(x => x.Key[..4]).Distinct()) talks[y] = talks.GetValueOrDefault(y) + 1;
        }
        return new YearSum(days.Values.ToList(), talks);
    }

    private Book Load()
    {
        try
        {
            if (File.Exists(path) && JsonSerializer.Deserialize<Book>(File.ReadAllText(path, Encoding.UTF8), Json) is { Files: not null, Talks: not null } b
                && b.Talks.All(t => t.Value?.D != null && t.Value.D.All(d => d.Value != null && d.Key.Length == 10)))
                return b;
            if (File.Exists(path)) File.Copy(path, path + ".broken", overwrite: true);   // 못 읽는 장부를 덮어쓰면 지워진 기록의 숫자를 되찾을 길이 없다
        }
        catch (JsonException) { try { File.Copy(path, path + ".broken", overwrite: true); } catch (IOException) { } }
        return new Book();
    }

    private void Save(Book book)
    {
        var old = DateTime.Now.AddDays(-KeepDays).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        foreach (var (sid, t) in book.Talks.ToList())
        {
            foreach (var k in t.D.Keys.Where(k => string.CompareOrdinal(k, old) < 0).ToList()) t.D.Remove(k);
            if (t.D.Count == 0 && t.Last < DateTime.UtcNow.AddDays(-KeepDays)) book.Talks.Remove(sid);
        }
        try
        {
            File.WriteAllText(path + ".tmp", JsonSerializer.Serialize(book, Json), new UTF8Encoding(false));
            File.Move(path + ".tmp", path, overwrite: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }
}
