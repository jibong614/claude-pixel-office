using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>모든 대화에서 찾기(전체 기록)와 찾은 자리의 앞뒤 대화.</summary>
public sealed class ChatSearchTests : IDisposable
{
    private static readonly JsonSerializerOptions Raw = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };   // Claude Code 처럼 한글을 그대로 적는다
    private readonly string _root = Path.Combine(Path.GetTempPath(), "co-find-" + Guid.NewGuid().ToString("N"));

    public void Dispose() { try { Directory.Delete(_root, true); } catch (IOException) { } }

    private static string User(string text, int sec) =>
        JsonSerializer.Serialize(new { type = "user", timestamp = At(sec), cwd = @"C:\Projects\acme\shop", message = new { role = "user", content = text } }, Raw);

    private static string Say(string text, int sec) =>
        JsonSerializer.Serialize(new { type = "assistant", timestamp = At(sec), message = new { id = "m" + sec, content = new object[] { new { type = "text", text } } } }, Raw);

    private static string At(int sec) => new DateTime(2026, 12, 25, 1, 0, 0, DateTimeKind.Utc).AddSeconds(sec).ToString("yyyy-MM-ddTHH:mm:ssZ");

    private string Write(string project, string id, params string[] lines)
    {
        var dir = Directory.CreateDirectory(Path.Combine(_root, project)).FullName;
        var path = Path.Combine(dir, id + ".jsonl");
        File.WriteAllText(path, string.Join("\n", lines) + "\n", new UTF8Encoding(false));
        return path;
    }

    [Fact]
    public void Find_LooksThroughEveryConversation_NewestFirst()
    {
        Write("p1", "old", JsonSerializer.Serialize(new { type = "custom-title", customTitle = "장바구니" }), User("배송비 계산 고쳐줘", 0), Say("배송비를 고쳤어요", 5));
        Write("p2", "new", User("Retry 로직 점검", 100), Say("배송비와 상관없어요", 110));
        Write("p2", "none", User("다른 이야기", 200));

        var found = ChatSearch.Find(_root, "배송비");
        Assert.Equal(["new", "old"], found.Select(f => f.Id));
        Assert.Equal("장바구니", found[1].Name);
        Assert.Equal(@"C:\Projects\acme\shop", found[1].Folder);
        Assert.Equal(2, found[1].Total);
        Assert.Equal(["ai", "me"], found[1].Hits.Select(h => h.Who));   // 최근 것부터

        Assert.Single(ChatSearch.Find(_root, "retry"));   // 대소문자 구분 없음
        Assert.Empty(ChatSearch.Find(_root, "배"));        // 한 글자는 찾지 않는다
    }

    [Fact]
    public void Find_SkipsToolResultsAndHiddenText_AndMasksSecrets()
    {
        var toolResult = JsonSerializer.Serialize(new { type = "user", timestamp = At(1), message = new { role = "user", content = new object[] { new { type = "tool_result", tool_use_id = "t1", content = "찾을말 파일 내용" } } } }, Raw);
        var meta = JsonSerializer.Serialize(new { type = "user", isMeta = true, message = new { content = "찾을말 스킬" } }, Raw);
        Write("p", "a", toolResult, meta, User("안녕<system-reminder>찾을말</system-reminder>", 2), Say("키 sk-ant-api03-abcdef1234567890abcdef1234567890", 3));
        Assert.Empty(ChatSearch.Find(_root, "찾을말"));
        Assert.Empty(ChatSearch.Find(_root, "abcdef1234567890"));
    }

    [Fact]
    public void Find_MatchesQuotesBackslashesAndEscapedText()
    {
        Write("p", "a", User("경로는 C:\\Temp\\a.txt 이고 이름은 \"홍시\" 야", 0));
        Write("p", "b", JsonSerializer.Serialize(new { type = "user", timestamp = At(1), message = new { role = "user", content = "이스케이프된 한글" } }));   // \uXXXX 로 적힌 기록
        Assert.Single(ChatSearch.Find(_root, @"C:\Temp\a"));
        Assert.Single(ChatSearch.Find(_root, "\"홍시\""));
        Assert.Equal("b", Assert.Single(ChatSearch.Find(_root, "이스케이프")).Id);
    }

    [Fact]
    public void Find_KeepsLatestHits_AndPositionLeadsBackToTheConversation()
    {
        // 1MB 읽기 단위를 넘는 긴 줄이 사이에 있어도 자리가 맞아야 한다
        var lines = Enumerable.Range(0, 60).SelectMany(i => new[] { User($"지시 {i} 번째", i * 2), Say(i == 30 ? new string('가', 900_000) : $"답 {i} 번째", i * 2 + 1) }).ToArray();
        var path = Write("p", "big", lines);
        var f = Assert.Single(ChatSearch.Find(_root, "번째"));
        Assert.Equal(119, f.Total);
        Assert.Equal(ChatSearch.MaxHits, f.Hits.Count);
        Assert.Equal("답 59 번째", f.Hits[0].Text);

        var hit = Assert.Single(Assert.Single(ChatSearch.Find(_root, "지시 40 번째")).Hits);
        var (items, before) = ChatHistory.Around(path, hit.Pos, before: 2, after: 3);
        Assert.Equal(["지시 39 번째", "답 39 번째", "지시 40 번째", "답 40 번째", "지시 41 번째"], items.Select(i => i.Text));
        Assert.Equal(2, before);
    }

    [Fact]
    public void Find_StopsWhenANewSearchStarts()
    {
        Write("p", "a", User("찾을말", 0));
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        Assert.Throws<OperationCanceledException>(() => ChatSearch.Find(_root, "찾을말", cts.Token));
    }
}
