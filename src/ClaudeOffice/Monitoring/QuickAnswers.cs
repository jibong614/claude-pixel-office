using System.Text.Json;
using System.Text.RegularExpressions;
namespace ClaudeOffice.Monitoring;

/// <summary>직원이 일을 마치며 따로 적어 둔 것: 한 일 요약, 물음, 고를 수 있는 답.</summary>
internal sealed record WrapUp(string? Recap, string? Ask, string[] Answers);

/// <summary>
/// 직원의 물음에 한 번 눌러 할 수 있는 답. 단추에 적힌 말이 그대로 전해진다.
/// 잘못된 답을 권하느니 안 권하는 쪽으로 좁게 잡는다: 직원이 고를 답을 적어 두었거나, 답 전체에 물음이 "…할까요?"·"…할지 정해 주세요" 하나뿐일 때만.
/// </summary>
internal static partial class QuickAnswers
{
    private const int MaxAnswers = 4, MaxLabel = 60, MaxAsk = 200, MaxRecap = 300;

    public static WrapUp? WrapOf(JsonElement input)
    {
        if (input.ValueKind != JsonValueKind.Object) return null;
        string[] answers = [];
        if (input.TryGetProperty("actions", out var a) && a.ValueKind == JsonValueKind.Array)
            answers = [.. a.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Object).Select(x => ToolCatalog.Str(x, "label")?.Trim())
                .Where(x => x is { Length: > 0 and <= MaxLabel } && x[0] != '/').Select(x => x!).Distinct().Take(MaxAnswers)];
        return new WrapUp(Text("recap", MaxRecap), Text("ask", MaxAsk), answers);

        string? Text(string key, int max) => ToolCatalog.Str(input, key) is { } t && !string.IsNullOrWhiteSpace(t) ? ToolCatalog.Clip(t.Trim(), max) : null;
    }

    /// <param name="text">물음이 든 답 전체 — 다른 물음이 또 있으면 "네"가 무엇에 대한 답인지 알 수 없다.</param>
    public static string[]? For(string ask, string text)
    {
        if (TranscriptParser.QuestionsIn(text) is not [var one] || !ask.Contains(one, StringComparison.Ordinal)) return null;
        var q = TranscriptParser.Bare(one);
        return YesNoKo(q) ? ["네, 그렇게 해 주세요", "아니요, 그대로 두세요"]
            : YesNoEn().IsMatch(q) && !ChoiceEn().IsMatch(q) ? ["Yes, please go ahead", "No, leave it as it is"]
            : null;
    }

    /// <summary>"커밋하고 푸시할까요?"처럼 하나를 해도 되는지 묻는가. 고르거나("A로 할까요, B로 할까요") 짐작하거나("때문일까요?") 부탁하는("있을까요?") 말은 아니다.</summary>
    private static bool YesNoKo(string q)
    {
        if (NotYesNoKo().IsMatch(q)) return false;
        var asks = EndKo().Matches(q).Where(m => (m.Value[0] - '가') % 28 == 8).ToList();   // 받침 ㄹ — 할·될·지울
        return asks.Count == 1 && LastKo().IsMatch(q[asks[0].Index..]);
    }

    [GeneratedRegex(@"[가-힣](?:까요|지(?=[\s,도는를]))")]
    private static partial Regex EndKo();

    [GeneratedRegex(@"^.(?:까요\?|지(?:를|는)?\s(?:알려|정해|말씀해|답해)\s?(?:주세요|주십시오)[.!]?)$")]
    private static partial Regex LastKo();

    [GeneratedRegex(@"어느|어떤|어떻|어디|언제|무엇|무슨|뭐|뭘|누가|누구|몇|얼마|얼만|왜\s|아니면|또는|혹은|\s중에?\s|[가-힣]지\s?말지|(?:있을|없을|맞을|좋을|나을|않을|싶을|(?<![줄붙높보들먹죽녹])일)(?:까요\?$|지\s)")]
    private static partial Regex NotYesNoKo();

    [GeneratedRegex(@"^(?:(?:so|and|ok|okay),?\s+)?(?:should I|shall (?:I|we)|(?:do you )?want me to|would you like me to|may I|can I|is it ok(?:ay)? (?:if I|to))\b.*\?$", RegexOptions.IgnoreCase)]
    private static partial Regex YesNoEn();

    [GeneratedRegex(@"\b(?:or|which|what|when|where|how)\b", RegexOptions.IgnoreCase)]
    private static partial Regex ChoiceEn();
}
