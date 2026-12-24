using System.IO;
using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using Xunit;

namespace ClaudeOffice.Tests;

public class UpdateNewsTests
{
    private static string Read(string path, [CallerFilePath] string here = "") =>
        File.ReadAllText(Path.Combine(Path.GetDirectoryName(here)!, "..", "..", path));

    [Fact]
    public void 업데이트_뉴스의_버전과_날짜가_변경_기록과_같다()
    {
        var log = Regex.Matches(Read("docs/CHANGELOG.md"), @"(?m)^## (\d+\.\d+\.\d+) — (\d{4}-\d\d-\d\d)").Select(m => (m.Groups[1].Value, m.Groups[2].Value)).ToList();
        var news = Regex.Matches(Read("src/ClaudeOffice/wwwroot/office.js"), @"(?m)^  news\('([\d.]+)', '([\d-]+)'|^    ver: 'v([\d.]+)',\s+date: '([\d-]+)'")
            .Select(m => m.Groups[1].Success ? (m.Groups[1].Value, m.Groups[2].Value) : (m.Groups[3].Value, m.Groups[4].Value)).ToList();

        Assert.Equal(log[0], news[0]);
        Assert.Empty(news.Except(log));
        Assert.Equal(news.OrderByDescending(n => Version.Parse(n.Item1)), news);
        Assert.Equal(news.Count, news.Distinct().Count());
    }

    /// <summary>frame 은 1초에 수십 번 불린다 — 거기서 준비 함수를 부르면 클릭 처리기가 끝없이 쌓인다(1.9.29~1.9.88 에 있던 일).</summary>
    [Fact]
    public void FrameLoop_DoesNotSetThingsUp()
    {
        var js = Read("src/ClaudeOffice/wwwroot/office.js").ReplaceLineEndings("\n");
        var body = Regex.Match(js, @"\nfunction frame\(ts\) \{[^\n]*\n.*?\n\}\n", RegexOptions.Singleline).Value;
        Assert.Contains("requestAnimationFrame(frame)", body);
        Assert.DoesNotMatch(@"\binit[A-Z]\w*\(|addEventListener|new MutationObserver|setInterval\(", body);
        Assert.Single(Regex.Matches(js, @"(?m)^\s*initUpdateNews\(\);"));
    }
}
