using System.IO;
using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>직원이 일하는 중에 사람이 끼워 넣은 말(queued_command 첨부).</summary>
public sealed class BetweenTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "co-between-" + Guid.NewGuid().ToString("N"));
    private string Root => Path.Combine(_dir, "projects");
    public BetweenTests() => Directory.CreateDirectory(Path.Combine(Root, "C--acme"));
    public void Dispose() { try { Directory.Delete(_dir, true); } catch (IOException) { } }

    private static readonly DateTime Start = DateTime.UtcNow.AddMinutes(-30);
    private static string At(int s) => Start.AddSeconds(s).ToString("yyyy-MM-ddTHH:mm:ss.fffZ");
    private static string Queued(int s, object prompt, string kind = "human", string mode = "prompt", bool meta = false) => JsonSerializer.Serialize(new { type = "attachment", sessionId = "b1", uuid = "q" + s, timestamp = At(s), attachment = new { type = "queued_command", prompt, commandMode = mode, isMeta = meta, origin = new { kind } } });
    private static string User(int s, string text) => JsonSerializer.Serialize(new { type = "user", sessionId = "b1", uuid = "u" + s, timestamp = At(s), message = new { role = "user", content = text } });
    private static string Edit(int s) => JsonSerializer.Serialize(new { type = "assistant", sessionId = "b1", uuid = "e" + s, timestamp = At(s), message = new { id = "e" + s, stop_reason = "tool_use", content = new object[] { new { type = "tool_use", id = "t" + s, name = "Edit", input = new { file_path = "C:\\acme\\a.cs" } } } } });
    private static string Done(int s) => JsonSerializer.Serialize(new { type = "user", sessionId = "b1", uuid = "r" + s, timestamp = At(s), message = new { role = "user", content = new object[] { new { type = "tool_result", tool_use_id = "t" + (s - 1), content = "ok" } } }, toolUseResult = new { structuredPatch = new[] { new { lines = new[] { "+b" } } } } });
    private static string Say(int s, string text) => JsonSerializer.Serialize(new { type = "assistant", sessionId = "b1", uuid = "a" + s, timestamp = At(s), message = new { id = "a" + s, stop_reason = "end_turn", content = new object[] { new { type = "text", text } } } });

    private static TranscriptState Run(params string[] lines)
    {
        var s = new TranscriptState("b1.jsonl", "b1", null);
        foreach (var l in lines) TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(l));
        return s;
    }

    [Fact]
    public void AddedWords_BecomeLastPrompt_ButWorkGoesOn()
    {
        var s = Run(User(0, "버그 고쳐줘"), Edit(1), Done(2), Queued(3, "색도 바꿔줘"), JsonSerializer.Serialize(new { type = "last-prompt", lastPrompt = "버그 고쳐줘" }));
        Assert.Equal(("색도 바꿔줘", 2, 2), (s.LastPrompt, s.Prompts, s.Stage));
        Assert.Single(s.Changed);
        TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(User(9, "다음 일")));
        Assert.Equal("다음 일", s.LastPrompt);
        Assert.Empty(s.Changed);
    }

    [Fact]
    public void AfterTheAnswer_ItIsANewInstruction()
    {
        var s = Run(User(0, "버그 고쳐줘"), Edit(1), Done(2), Say(3, "고쳤어요"), Queued(4, new object[] { new { type = "text", text = "색도 바꿔줘" }, new { type = "image" } }));
        Assert.Equal(("색도 바꿔줘", 1, default(DateTime)), (s.LastPrompt, s.Stage, s.DoneUtc));
    }

    [Fact]
    public void NoticesAndOtherAgents_AreNotInstructions()
    {
        var s = Run(User(0, "버그 고쳐줘"), Edit(1), Queued(2, "<task-notification>x</task-notification>", "task-notification", "task-notification"), Queued(3, "나는 인턴", "peer"), Queued(4, "알림", meta: true), Queued(5, new object[] { new { type = "image" } }));
        Assert.Equal(("버그 고쳐줘", 1), (s.LastPrompt, s.Prompts));
    }

    [Fact]
    public void ChatRoomSearchAndCounts_IncludeIt()
    {
        var file = Path.Combine(Root, "C--acme", "b1.jsonl");
        File.WriteAllText(file, string.Concat(new[] { User(0, "버그 고쳐줘"), Edit(1), Done(2), Queued(3, "색도 바꿔줘"), Queued(4, "색도 바꿔줘"), Queued(5, "색도 바꿔줘"), Say(6, "다 했어요") }.Select(l => l + "\n")));
        Assert.Equal(["me", "work", "me", "me", "me", "ai"], ChatHistory.Read(file).Items.Select(i => i.Who));
        Assert.Equal(3, Assert.Single(ChatSearch.Find(Root, "색도")).Total);
        Assert.Equal(4, new YearLedger(Path.Combine(_dir, "year.json")).Update(Root).Days.Sum(d => d.Prompts));
        var h = new Habits(Path.Combine(_dir, "habits.json"));
        h.Update(Root);
        Assert.Equal(["색도 바꿔줘"], h.Top!);
        var s = new TranscriptState(file, "b1", null);
        DayStats.ScanPrefix(s, new FileInfo(file).Length);
        Assert.Equal(4, s.Today.GetRange(DateTime.Now.Date.AddDays(-1), DateTime.Now.Date).Sum(d => d.Prompts));
    }
}
