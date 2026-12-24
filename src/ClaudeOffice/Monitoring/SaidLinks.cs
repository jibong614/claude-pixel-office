using System.IO;
using System.Text.RegularExpressions;

namespace ClaudeOffice.Monitoring;

/// <summary>
/// 직원의 답에 적힌 파일과 웹 주소를 누를 수 있게 한다. 답은 바깥 글의 영향을 받을 수 있으므로:
/// 파일은 이 PC 의 드라이브에 정말 있는 것만 위치를 알려 주고(여는 쪽은 탐색기에서 짚기만 한다),
/// 네트워크 경로는 들여다보지도 않는다(보는 것만으로 로그인 정보가 상대에게 간다). 주소는 http·https 만.
/// </summary>
internal static partial class SaidLinks
{
    private const int MaxLength = 400;

    /// <param name="said">답에 적힌 그대로(전체 경로, 작업 폴더에서 본 경로, 파일 이름, 뒤에 붙은 줄 번호까지).</param>
    /// <param name="cwd">그 직원의 작업 폴더.</param>
    /// <param name="changed">그 직원이 이번 지시에서 고친 파일 — 이름만 적었을 때 찾는다.</param>
    /// <returns>있는 파일·폴더의 전체 경로. 없으면 null.</returns>
    public static string? PathOf(string? said, string? cwd, IEnumerable<string>? changed = null)
    {
        if (said is not { Length: > 2 and <= MaxLength }) return null;
        var path = said.Trim();
        if (path.StartsWith("file:///", StringComparison.OrdinalIgnoreCase)) path = path[8..];
        path = LineTail().Replace(path, "");
        if (path.Contains('%')) path = Uri.UnescapeDataString(path);
        if (path.Length > 3 && path[0] == '/' && char.IsAsciiLetter(path[1]) && path[2] == '/') path = path[1] + ":" + path[2..];   // Git Bash 의 /d/…
        path = path.Replace('/', '\\');
        if (path.Length < 3 || path[0] == '\\' || path.IndexOfAny(['"', '<', '>', '|', '*', '?']) >= 0 || path.Any(char.IsControl) || path.IndexOf(':', 2) >= 0) return null;
        try
        {
            if (path[1] == ':') return path[2] == '\\' && char.IsAsciiLetter(path[0]) ? Real(path) : null;
            if (path.Contains(':') || !path.Contains('\\') && !Path.HasExtension(path)) return null;   // 낱말 하나는 폴더 이름과 우연히 같을 수 있다
            // 작업 폴더에서, 없으면 저장소의 맨 위까지 올라가며
            if (cwd is { Length: > 2 } && char.IsAsciiLetter(cwd[0]) && cwd[1] == ':' && OnThisPc(cwd))
                for (var d = new DirectoryInfo(cwd); d != null; d = d.Parent)
                {
                    if (Real(Path.Combine(d.FullName, path)) is { } found) return found;
                    if (Path.Exists(Path.Combine(d.FullName, ".git"))) break;
                }
            return changed?.FirstOrDefault(f => f.Replace('/', '\\').EndsWith('\\' + path, StringComparison.OrdinalIgnoreCase)) is { } hit ? Real(hit.Replace('/', '\\')) : null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException or System.Security.SecurityException) { return null; }
    }

    private static string? Real(string path)
    {
        var full = Path.GetFullPath(path);
        return full.Length > 3 && full[1] == ':' && OnThisPc(full) && Path.Exists(full) ? full : null;
    }

    /// <summary>전체 경로 그대로 이 PC 에 있으면 그 경로를(줄 번호나 %20 을 풀지 않는다).</summary>
    public static string? OnDisk(string? path)
    {
        if (path is not { Length: > 3 } || !char.IsAsciiLetter(path[0]) || path[1] != ':' || path[2] is not ('\\' or '/') || path.Contains('"')) return null;
        try { return Real(path); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException or System.Security.SecurityException) { return null; }
    }

    private static bool OnThisPc(string path) => new DriveInfo(path[..1]).DriveType is DriveType.Fixed or DriveType.Removable;

    /// <summary>브라우저로 열어도 되는 주소면 정리한 꼴로.</summary>
    public static string? WebOf(string? said) =>
        said is { Length: > 8 and <= 2000 } && Uri.TryCreate(said.Trim(), UriKind.Absolute, out var u)
        && (u.Scheme == Uri.UriSchemeHttps || u.Scheme == Uri.UriSchemeHttp) && u.Host.Length > 0 && u.UserInfo.Length == 0 ? u.AbsoluteUri : null;

    // a.cs:12 · a.cs:12-20 · a.cs#L12-L20
    [GeneratedRegex(@"(?:#L?\d+(?:-L?\d+)?|(?<=.{2}):\d+(?:[-:]\d+)?)$")] private static partial Regex LineTail();
}
