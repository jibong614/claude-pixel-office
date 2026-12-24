using System.Text.Json;
using ClaudeOffice.Monitoring;
using Xunit;

namespace ClaudeOffice.Tests;

public class ApiPriceTests
{
    private const string Million = """{"input_tokens":1000000,"output_tokens":1000000}""";

    private static (double Cost, double Saved)? Of(string? model, string usage)
    {
        using var doc = JsonDocument.Parse(usage);
        return ApiPrice.Of(model, doc.RootElement);
    }

    [Theory]
    [InlineData("claude-fable-5-2", 48)]
    [InlineData("claude-fable-5", 60)]
    [InlineData("claude-opus-5-6", 24)]
    [InlineData("claude-opus-5-5", 24)]
    [InlineData("claude-opus-5", 30)]
    [InlineData("claude-opus-4-8", 30)]
    [InlineData("claude-opus-4-1-20250805", 90)]
    [InlineData("claude-opus-4-20250514", 90)]
    [InlineData("claude-sonnet-5-6", 12)]
    [InlineData("claude-sonnet-4-5-20250929", 18)]
    [InlineData("claude-haiku-5-5", 3)]
    [InlineData("claude-haiku-4-5-20251001", 6)]
    [InlineData("us.anthropic.claude-opus-5-6-v1", 24)]
    public void 모델마다_공식_가격으로_센다(string model, double dollars) => Assert.Equal(dollars, Of(model, Million)!.Value.Cost, 6);

    [Theory]
    [InlineData(null)]
    [InlineData("<synthetic>")]
    [InlineData("gemini-3-pro")]
    [InlineData("claude-3-5-sonnet-20241022")]
    [InlineData("claude-haiku-4")]
    public void 가격을_모르는_모델은_세지_않는다(string? model) => Assert.Null(Of(model, Million));

    [Fact]
    public void 캐시는_읽기와_한시간_다섯분_쓰기를_나눠_센다()
    {
        var p = Of("claude-opus-5-6", """{"input_tokens":0,"output_tokens":0,"cache_read_input_tokens":1000000,"cache_creation_input_tokens":2000000,"cache_creation":{"ephemeral_1h_input_tokens":1000000,"ephemeral_5m_input_tokens":1000000}}""")!.Value;
        Assert.Equal(0.20 + 8 + 5, p.Cost, 6);
        Assert.Equal(12 - 13.2, p.Saved, 6);
        Assert.Equal(5, Of("claude-opus-5-6", """{"cache_creation_input_tokens":1000000}""")!.Value.Cost, 6);
    }

    [Fact]
    public void 빠른_모드와_웹_검색과_짧은_하이쿠_요청()
    {
        Assert.Equal(48, Of("claude-opus-5-6", """{"input_tokens":1000000,"output_tokens":1000000,"speed":"fast"}""")!.Value.Cost, 6);
        Assert.Equal(0.03, Of("claude-opus-5-6", """{"server_tool_use":{"web_search_requests":3}}""")!.Value.Cost, 6);
        Assert.Equal(0.01 + 0.05, Of("claude-haiku-5-5", """{"input_tokens":100000,"output_tokens":100000}""")!.Value.Cost, 6);
    }
}
