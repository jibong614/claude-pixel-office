using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>물음에 한 번 눌러 답하기: 무엇을 권하고 무엇은 권하지 않는가.</summary>
public class QuickAnswerTests
{
    private static string[]? For(string text) => TranscriptParser.AskOf(text) is { } ask ? QuickAnswers.For(ask, text) : null;

    [Theory]
    [InlineData("다 고쳤습니다.\n\n커밋하고 푸시할까요?")]
    [InlineData("시험 자료가 남았습니다. 지워도 될까요?")]
    [InlineData("**쪽수를 줄일까요?**")]
    [InlineData("이 파일을 지울까요? 다른 것은 건드리지 않습니다.")]
    [InlineData("1~3번을 진행할까요?")]
    [InlineData("켤까요?")]
    [InlineData("고칠지 말씀해 주세요.")]
    [InlineData("시험이 끝났습니다.\n\n이 값도 커밋할지 정해 주세요.")]
    public void YesNo_IsOffered_ForOnePlainQuestion(string text) => Assert.Equal(["네, 그렇게 해 주세요", "아니요, 그대로 두세요"], For(text)!);

    [Theory]
    [InlineData("The fix is ready. Want me to commit and push it?")]
    [InlineData("Should I delete the old files?")]
    public void YesNo_IsOffered_InEnglish(string text) => Assert.Equal(["Yes, please go ahead", "No, leave it as it is"], For(text)!);

    [Theory]
    [InlineData("어느 쪽으로 할까요?")]
    [InlineData("둘을 합칠까요, 아니면 따로 둘까요?")]
    [InlineData("왼쪽에 놓을까요, 오른쪽에 놓을까요?")]
    [InlineData("혹시 캐시 때문일까요?")]
    [InlineData("로그를 보내 주실 수 있을까요?")]
    [InlineData("이 값이 맞나요?")]
    [InlineData("이어서 시험을 할지, 여기서 멈출지 정해 주세요.")]
    [InlineData("켜 둘지 그 창에서 정해 주세요.")]
    [InlineData("이 값이 맞을지 알려 주세요.")]
    [InlineData("커밋할까요?\n\n그리고 옛 파일도 지울까요?")]
    [InlineData("정하실 것:\n1. 이름을 바꿀까요?\n2. 색은 어떤 것이 좋으세요?")]
    [InlineData("Should I merge it or wait?")]
    [InlineData("Which one should I use?")]
    [InlineData("다 끝났습니다.")]
    public void NothingIsOffered_WhenYesIsNotAnAnswer(string text) => Assert.Null(For(text));

    private static void Apply(TranscriptState s, string line) => TranscriptParser.Apply(s, Encoding.UTF8.GetBytes(line));

    private static string Line(string type, string at, string stop, object block) =>
        JsonSerializer.Serialize(new { type, timestamp = $"2026-12-25T01:00:{at}Z", message = new { id = "m" + at, stop_reason = stop, content = new[] { block } } });
    private static string Wrap(string id, string input) => Line("assistant", "03", "tool_use", new { type = "tool_use", id, name = "mcp__ccd_turn__wrap_up", input = JsonDocument.Parse(input).RootElement });
    private static string Result(string id, bool error) => Line("user", "04", "", new { type = "tool_result", tool_use_id = id, is_error = error, content = "ok" });
    private static string Said(string text) => Line("assistant", "05", "end_turn", new { type = "text", text });
    private const string Told = """{"type":"user","timestamp":"2026-12-25T01:00:00Z","message":{"content":"봐 줘"}}""";
    private const string Input = """{"recap":"색을 하나로 맞췄습니다.","ask":"어느 쪽으로 고칠까요?","actions":[{"label":"코드에서 고치기"},{"label":"설정만 바꾸기"},{"label":"/clear"},{"label":""}]}""";
    private static JsonElement Dto(TranscriptState s) => JsonDocument.Parse(SnapshotBuilder.Build([s], new DateTime(2026, 12, 25, 1, 1, 0, DateTimeKind.Utc), TimeSpan.FromHours(12))).RootElement.GetProperty("sessions")[0].Clone();

    [Fact]
    public void WrapUp_GivesItsQuestion_AnswersAndRecap_UntilNextInstruction()
    {
        var s = new TranscriptState("a.jsonl", "wrap-1", null);
        Apply(s, Told); Apply(s, Wrap("t1", Input)); Apply(s, Result("t1", false)); Apply(s, Said("맞췄습니다. 자세한 것은 위에 적었습니다."));
        Assert.Equal("어느 쪽으로 고칠까요?", s.Ask);
        Assert.Equal(["코드에서 고치기", "설정만 바꾸기"], s.Answers!);   // 슬래시 명령과 빈 것은 뺀다
        var e = Dto(s);
        Assert.Equal("색을 하나로 맞췄습니다.", e.GetProperty("recap").GetString());
        Assert.Equal(2, e.GetProperty("answers").GetArrayLength());

        Apply(s, Told.Replace("01:00:00", "01:05:00"));
        Assert.Null(s.Ask);
        Assert.Null(s.Wrap);
    }

    [Fact]
    public void WrapUp_ThatFailed_IsNotUsed()
    {
        var s = new TranscriptState("a.jsonl", "wrap-2", null);
        Apply(s, Told); Apply(s, Wrap("t1", Input)); Apply(s, Result("t1", true)); Apply(s, Said("맞췄습니다. 커밋할까요?"));
        Assert.Equal("맞췄습니다. 커밋할까요?", s.Ask);
        Assert.Equal("네, 그렇게 해 주세요", s.Answers![0]);
    }
}
