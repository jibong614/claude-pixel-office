using System.Text.Json;
using ClaudeOffice.Monitoring;

namespace ClaudeOffice;

/// <summary>알림 한 건. SessionId: 누르면 열어 줄 직원.</summary>
internal sealed record Notice(string Title, string Text, string? SessionId);

/// <summary>
/// PC 알림을 띄울 때를 고른다 — 감시기가 만든 스냅샷(JSON)을 받아 직원별 상태 변화를 본다.
///   - ✋ 승인·질문을 기다리기 시작함(훅 없이 추정한 승인 대기는 15초 넘게 이어질 때만 — 잠깐 걸린 파일 수정을 잘못 알리지 않게)
///   - ⚠️ 오류로 멈춤(로그인 풀림·사용 한도 등)
///   - 오래(설정 분 넘게) 일하던 직원이 일을 마치고 쉬기 시작함
///   - 위의 ✋·⚠️ 를 설정 분 넘게 그대로 둠(최대 3번), 켜 두었으면 마친 일을 확인하지 않음(한 번)
/// 띄울지 말지(창을 보고 있는지·방해 금지 시간)는 부르는 쪽이 정한다. 감시 스레드와 시계(조용할 때는 스냅샷이 새로 나오지 않아서)에서 불린다.
/// </summary>
internal sealed class Notifier
{
    private static readonly TimeSpan EstimatedWaitDelay = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan TooOld = TimeSpan.FromMinutes(10);   // 프로그램을 켜기 전부터 기다리던 것까지 한꺼번에 알리지 않게

    // 일하는 중으로 보는 상태(승인 대기는 일하던 도중에 잠깐 멈춘 것이라 이어서 센다)
    private static readonly HashSet<string> Busy = new(StringComparer.Ordinal)
    {
        "thinking", "talking", "reading", "searching", "writing", "running", "browsing", "delegating", "planning", "working", "waiting",
    };

    private sealed class Track
    {
        public bool WaitNotified;
        public long WaitNoticeAt;   // 마지막으로 ✋·⚠️ 를 알린 시각(ms)
        public int WaitAgain;       // 이번 기다림에서 다시 알린 횟수
        public long DoneReminded;   // 확인하라고 다시 알린 "마친 시각"
        public long BusySince;   // 이번 일을 시작한 시각(ms). 0 = 일하는 중 아님
    }

    private const int MaxAgain = 3;
    private readonly object _lock = new();
    private readonly Dictionary<string, Track> _tracks = new(StringComparer.Ordinal);

    /// <param name="nameOf">세션 ID·원래 이름 → 보여 줄 이름(별명이 있으면 별명)</param>
    /// <param name="seenAt">세션 ID → 그 직원의 일을 마지막으로 확인한 시각(ms). null 이면 마친 일은 다시 알리지 않는다.</param>
    /// <param name="at">지금 시각(ms). null 이면 스냅샷이 만들어진 시각</param>
    public List<Notice> OnSnapshot(string json, Func<string, string, string> nameOf, Func<string, long>? seenAt = null, long? at = null)
    {
        lock (_lock) return Check(json, nameOf, seenAt, at);
    }

    private List<Notice> Check(string json, Func<string, string, string> nameOf, Func<string, long>? seenAt, long? at)
    {
        var notices = new List<Notice>();
        var s = App.Settings;
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        long now = at ?? root.GetProperty("now").GetInt64();
        bool hooksOn = root.TryGetProperty("hooks", out var h) && h.ValueKind == JsonValueKind.Object
                       && h.TryGetProperty("state", out var hs) && hs.GetString() == "on";

        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var e in root.GetProperty("sessions").EnumerateArray())
        {
            var id = e.GetProperty("id").GetString()!;
            var act = e.GetProperty("act").GetString() ?? "";
            long since = e.GetProperty("since").GetInt64();
            var name = nameOf(id, e.GetProperty("name").GetString() ?? "");
            var text = e.GetProperty("text").GetString() ?? "";
            var team = e.GetProperty("team").GetString() ?? "";
            seen.Add(id);
            if (!_tracks.TryGetValue(id, out var t)) _tracks[id] = t = new Track();

            // ✋ 기다리기 시작 · ⚠️ 오류로 멈춤
            if (act is "waiting" or "asking" or "failed")
            {
                long waited = now - since;
                bool estimated = act == "waiting" && !hooksOn;
                var hand = act == "failed" ? "⚠️" : "✋";
                var what = $"{(act == "asking" ? L.T("질문에 답해 주세요", "Has a question for you") : text)} · {team}";
                if (!t.WaitNotified && waited >= (estimated ? EstimatedWaitDelay.TotalMilliseconds : 0))
                {
                    t.WaitNotified = true;
                    t.WaitNoticeAt = now;
                    t.WaitAgain = 0;
                    if (waited >= TooOld.TotalMilliseconds) t.WaitAgain = MaxAgain;   // 프로그램을 켜기 전부터 기다리던 것은 다시 알리지도 않는다
                    else if (s.NotifyWaiting) notices.Add(new Notice($"{hand} {name}", what, id));
                }
                else if (t.WaitNotified && s.NotifyWaiting && s.NotifyAgain && t.WaitAgain < MaxAgain && now - t.WaitNoticeAt >= s.NotifyAgainMinutes * 60_000L)
                {
                    t.WaitAgain++;
                    t.WaitNoticeAt = now;
                    notices.Add(new Notice(act == "failed"
                        ? L.T($"⚠️ {name} {Duration(waited)}째 멈춰 있어요", $"⚠️ {name} has been stopped for {Duration(waited)}")
                        : L.T($"✋ {name} {Duration(waited)}째 기다려요", $"✋ {name} has been waiting for {Duration(waited)}"), what, id));
                }
            }
            else t.WaitNotified = false;

            // 📋 마친 일을 확인하지 않음
            if (s.NotifyAgainDone && seenAt != null && act is "idle" or "sleeping"
                && e.TryGetProperty("done", out var dn) && dn.ValueKind == JsonValueKind.Number)
            {
                long done = dn.GetInt64(), passed = now - done - s.NotifyAgainMinutes * 60_000L;
                if (passed >= 0 && t.DoneReminded != done && done > seenAt(id))
                {
                    t.DoneReminded = done;
                    if (passed < TooOld.TotalMilliseconds)
                        notices.Add(new Notice(L.T($"📋 {name} 결재 대기", $"📋 {name} is waiting for review"),
                            L.T($"마친 지 {Duration(now - done)} 지났어요 · {team}", $"Finished {Duration(now - done)} ago · {team}"), id));
                }
            }

            // 오래 걸린 일이 끝남
            if (Busy.Contains(act))
            {
                if (t.BusySince == 0) t.BusySince = since;
            }
            else
            {
                if (act == "idle" && t.BusySince > 0)
                {
                    long worked = since - t.BusySince;
                    if (s.NotifyDone && worked >= s.NotifyDoneMinutes * 60_000L && now - since < TooOld.TotalMilliseconds)
                    {
                        var reply = e.TryGetProperty("reply", out var rp) && rp.ValueKind == JsonValueKind.String ? rp.GetString() : null;
                        var meta = L.T($"{Duration(worked)} 동안 일했어요 · {team}", $"Worked for {Duration(worked)} · {team}");
                        var body = !string.IsNullOrWhiteSpace(reply) ? $"{ToolCatalog.Clip(reply.Trim(), 110)}\n{meta}" : meta;
                        notices.Add(new Notice(L.T($"✅ {name} 일을 마쳤어요", $"✅ {name} is done"), body, id));
                    }
                }
                t.BusySince = 0;   // 쉬는 중·질문 중·잠·퇴근이면 다음 일은 새로 센다
            }
        }
        foreach (var id in _tracks.Keys.Where(k => !seen.Contains(k)).ToList()) _tracks.Remove(id);

        // 한꺼번에 여럿이면 하나로 묶는다(알림이 줄줄이 쌓이지 않게)
        if (notices.Count > 1)
        {
            var names = string.Join(", ", notices.Select(n => n.Title));
            return [new Notice(L.T($"Claude Office 알림 {notices.Count}건", $"Claude Office: {notices.Count} alerts"), names, notices[0].SessionId)];
        }
        return notices;
    }

    private static string Duration(long ms)
    {
        var t = TimeSpan.FromMilliseconds(ms);
        return t.TotalHours >= 1
            ? L.T($"{(int)t.TotalHours}시간 {t.Minutes}분", $"{(int)t.TotalHours}h {t.Minutes}m")
            : L.T($"{Math.Max(1, (int)t.TotalMinutes)}분", $"{Math.Max(1, (int)t.TotalMinutes)} min");
    }
}
