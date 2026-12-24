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
}
