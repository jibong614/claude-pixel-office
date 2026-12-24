using System.IO;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>되풀이해 친 짧은 지시 찾기.</summary>
public sealed class HabitsTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "co-habit-" + Guid.NewGuid().ToString("N"));
    private string Root => Path.Combine(_dir, "projects");
    private string Book => Path.Combine(_dir, "habits.json");

    public HabitsTests() => Directory.CreateDirectory(Path.Combine(Root, "C--acme"));
    public void Dispose() { try { Directory.Delete(_dir, true); } catch (IOException) { } }

    private static string User(string sid, int minAgo, string text) =>
        JsonSerializer.Serialize(new { type = "user", sessionId = sid, timestamp = DateTime.UtcNow.AddMinutes(-minAgo).ToString("yyyy-MM-ddTHH:mm:ss.fffZ"), message = new { role = "user", content = text } });
    private void Append(string file, params string[] lines) => File.AppendAllText(Path.Combine(Root, "C--acme", file + ".jsonl"), string.Concat(lines.Select(l => l + "\n")));
    private List<string> Top()
    {
        var h = new Habits(Book);
        h.Update(Root);
        return h.Top!.ToList();
    }

    [Fact]
    public void RepeatedShortInstructions_AreLearned_MostUsedFirst()
    {
        Append("a", User("a", 50, "테스트 해줘"), User("a", 49, "다음 개발 진행해줘"), User("a", 48, "다음개발 진행해줘."), User("a", 47, "테스트 해줘"));
        Assert.Empty(Top());                                        // 아직 두 번씩
        Append("b", User("b", 30, "다음 개발 진행해줘"), User("b", 29, "다음 개발 진행해줘"), User("b", 28, "테스트 해줘"));
        Assert.Equal(["다음 개발 진행해줘", "테스트 해줘"], Top());   // 다시 열어도 이어서 센다
        Assert.Equal(["다음 개발 진행해줘", "테스트 해줘"], Top());

        var again = new Habits(Book);
        again.Preload();
        Assert.Equal(2, again.Top!.Count);
    }

    [Fact]
    public void WordsSaidOnce_AreNotWrittenDown()
    {
        Append("a", User("a", 9, "비밀 계획 알려줘"), User("a", 8, "올려줘"), User("a", 7, "올려줘"), User("a", 6, "올려줘"));
        Assert.Equal(["올려줘"], Top());
        var saved = JsonSerializer.Deserialize<JsonElement>(File.ReadAllText(Book)).GetProperty("Says").EnumerateObject().Where(x => x.Value.TryGetProperty("T", out _));
        Assert.Equal("올려줘", Assert.Single(saved).Value.GetProperty("T").GetString());
    }

    [Fact]
    public void ReportsLongTextsAndCopiedLines_AreNotCounted()
    {
        string[] lines = [User("a", 9, "올려줘"), User("a", 8, "올려줘"), User("a", 7, "설치했어"), User("a", 6, "설치했어"), User("a", 5, "설치했어")];
        Append("a", lines);
        Append("b", [.. lines, .. Enumerable.Range(1, 3).Select(i => User("b", 4 - i, new string('가', 61))), User("b", 0, "Tool loaded."), User("b", 0, "/clear")]);   // 갈라져 나온 대화가 앞을 베낌
        Assert.Empty(Top());
    }
}
