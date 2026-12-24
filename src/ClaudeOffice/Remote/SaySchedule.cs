using System.IO;
using System.Text;
using System.Text.Json;

namespace ClaudeOffice.Remote;

/// <summary>예약한 지시 한 건. At: 보낼 시각(유닉스 밀리초). Fail: 못 보낸 까닭(late·gone·off) — 없으면 아직 기다리는 중.</summary>
internal sealed record ScheduledSay(string Id, string Sid, string Text, long At, string? Fail = null);

/// <summary>
/// 예약 지시 목록(데이터 폴더 schedule.json). 정한 시각이 되면 한 번만 꺼내 준다.
/// 보내기 전에 먼저 지우고 저장하므로, 보내는 도중 프로그램이 꺼져도 같은 지시가 두 번 가지 않는다.
/// 못 보낸 것은 까닭과 함께 남겨 사용자가 보고 지우게 한다.
/// </summary>
internal sealed class SaySchedule
{
    public const int MaxItems = 20;
    public static readonly TimeSpan MaxAhead = TimeSpan.FromHours(24);   // 세션의 지시 대기 훅이 길어야 하루 붙어 있다
    public static readonly TimeSpan MaxLate = TimeSpan.FromMinutes(10);  // PC 가 꺼졌거나 잠들어 이만큼 늦었으면 보내지 않는다(때를 놓친 지시가 갑자기 실행되지 않게)
    private static readonly TimeSpan KeepFailed = TimeSpan.FromDays(3);

    private static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    private readonly object _lock = new();
    private readonly string _path;
    private List<ScheduledSay> _items = [];

    public SaySchedule(string path)
    {
        _path = path;
        try
        {
            if (File.Exists(path) && JsonSerializer.Deserialize<List<ScheduledSay?>>(File.ReadAllText(path, Encoding.UTF8), Json) is { } saved)
                _items = saved.OfType<ScheduledSay>().Where(x => !string.IsNullOrEmpty(x.Id) && !string.IsNullOrEmpty(x.Sid) && !string.IsNullOrWhiteSpace(x.Text)).Take(MaxItems).ToList();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException) { }
    }

    public IReadOnlyList<ScheduledSay> Items { get { lock (_lock) return _items.OrderBy(x => x.At).ToList(); } }

    /// <param name="id">휴대폰이 미리 정한 번호(PC 가 받기 전에도 그 번호로 취소할 수 있게). 없으면 새로 만든다.</param>
    public bool Add(string sid, string text, long at, DateTimeOffset now, string? id = null)
    {
        if (id != null && (id.Length is < 8 or > 40 || !id.All(char.IsAsciiLetterOrDigit))) return false;
        text = text.Trim();
        if (text.Length > RemoteHub.MaxText) text = text[..RemoteHub.MaxText];
        long t = now.ToUnixTimeMilliseconds();
        // 화면과 여기의 시계 차이를 1분 봐준다
        if (sid.Length == 0 || text.Length == 0 || at < t - 60_000 || at > t + (long)MaxAhead.TotalMilliseconds + 60_000) return false;
        lock (_lock)
        {
            if (_items.Count >= MaxItems || id != null && _items.Any(x => x.Id == id)) return false;
            _items.Add(new ScheduledSay(id ?? Guid.NewGuid().ToString("N")[..12], sid, text, at));
            Save();
        }
        return true;
    }

    public bool Remove(string id)
    {
        lock (_lock)
        {
            if (_items.RemoveAll(x => x.Id == id) == 0) return false;
            Save();
            return true;
        }
    }

    /// <summary>때가 된 것을 꺼낸다. check: 지금 보낼 수 없는 까닭(보낼 수 있으면 null). Fail 이 있는 것은 목록에 남고, 없는 것은 부른 쪽이 보내야 한다.</summary>
    public List<ScheduledSay> TakeDue(DateTimeOffset now, Func<string, string?> check)
    {
        long t = now.ToUnixTimeMilliseconds();
        lock (_lock)
        {
            int old = _items.RemoveAll(x => x.Fail != null && t - x.At > KeepFailed.TotalMilliseconds);
            var due = _items.Where(x => x.Fail is null && x.At <= t).OrderBy(x => x.At)
                .Select(x => x with { Fail = t - x.At > MaxLate.TotalMilliseconds ? "late" : check(x.Sid) }).ToList();
            if (due.Count == 0 && old == 0) return due;
            var ids = due.Select(x => x.Id).ToHashSet();
            _items = _items.Where(x => !ids.Contains(x.Id)).Concat(due.Where(x => x.Fail != null)).ToList();
            Save();
            return due;
        }
    }

    private void Save()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_path)!);
            var tmp = _path + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(_items, Json), new UTF8Encoding(false));
            File.Move(tmp, _path, overwrite: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }
}
