using System.Text.Json;
using System.Text.RegularExpressions;

namespace ClaudeOffice.Monitoring;

/// <summary>
/// 답변 하나를 API 로 썼다면 얼마인지(달러). 공식 가격표 https://platform.claude.com/docs/en/about-claude/pricing (2026-12-25 확인).
/// 새 모델이 나오면 <see cref="Table"/> 에 한 줄 더한다. 표에 없는 새 버전은 같은 계열의 바로 앞 버전 값으로 어림하고,
/// Claude 가 아니거나 표보다 오래된 모델은 값을 모르는 것으로 둔다(지어내지 않는다).
/// </summary>
internal static partial class ApiPrice
{
    /// <summary>100만 토큰당 입력·출력 가격과, 캐시 읽기가 입력의 몇 배인지. Fast: 빠른 모드(입력·출력 2배)가 있는 모델.</summary>
    private readonly record struct Rate(string Family, int Version, double In, double Out, double Read = 0.1, bool Fast = false);

    // 계열별로 새 버전이 위. Version = 주*100 + 부
    private static readonly Rate[] Table =
    [
        new("fable", 502, 8, 40, 0.025, true), new("fable", 501, 10, 50, 0.025), new("fable", 500, 10, 50),
        new("mythos", 502, 8, 40, 0.025, true), new("mythos", 501, 10, 50, 0.025), new("mythos", 500, 10, 50),
        new("opus", 505, 4, 20, 0.05, true), new("opus", 500, 5, 25, 0.1, true), new("opus", 405, 5, 25), new("opus", 400, 15, 75),
        new("sonnet", 505, 2, 10, 0.05), new("sonnet", 500, 2, 10), new("sonnet", 400, 3, 15),
        new("haiku", 505, 0.5, 2.5), new("haiku", 405, 1, 5),
    ];

    private const double Write5m = 1.25, Write1h = 2, WebSearch = 0.01;

    // claude-opus-4-20250514 처럼 부 버전 자리에 날짜가 오는 이름은 부 버전 0
    [GeneratedRegex(@"claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)")]
    private static partial Regex Name();

    /// <summary>Cost: 값, Saved: 캐시가 없었다면 더 냈을 돈(캐시를 쓰기만 한 답변은 음수). 값을 모르는 모델이면 null.</summary>
    public static (double Cost, double Saved)? Of(string? model, JsonElement usage)
    {
        if (model == null || Name().Match(model.ToLowerInvariant()) is not { Success: true } m) return null;
        int version = int.Parse(m.Groups[2].Value) * 100 + (m.Groups[3].Success ? int.Parse(m.Groups[3].Value) : 0);
        var rate = Array.Find(Table, r => r.Family == m.Groups[1].Value && version >= r.Version);
        if (rate.Family == null) return null;

        long tin = ToolCatalog.Num(usage, "input_tokens"), read = ToolCatalog.Num(usage, "cache_read_input_tokens");
        long write = ToolCatalog.Num(usage, "cache_creation_input_tokens"), hour = 0, search = 0;
        if (usage.TryGetProperty("cache_creation", out var c) && c.ValueKind == JsonValueKind.Object)
            hour = Math.Min(write, ToolCatalog.Num(c, "ephemeral_1h_input_tokens"));
        if (usage.TryGetProperty("server_tool_use", out var st) && st.ValueKind == JsonValueKind.Object)
            search = ToolCatalog.Num(st, "web_search_requests");

        long all = tin + read + write;
        double k = rate.Fast && ToolCatalog.Str(usage, "speed") == "fast" ? 2 : 1;
        if (rate is { Family: "haiku", Version: 505 } && all <= 100_000) k = 0.2;   // Haiku 5.5 는 10만 토큰까지의 요청이 1/5 값
        double input = rate.In * k / 1e6, output = rate.Out * k / 1e6;

        double paid = input * (tin + read * rate.Read + hour * Write1h + (write - hour) * Write5m);
        return (paid + output * ToolCatalog.Num(usage, "output_tokens") + search * WebSearch, input * all - paid);
    }
}
