using System.Diagnostics;
using System.IO;

namespace ClaudeOffice;

/// <summary>
/// 새 Claude Code 세션을 새 콘솔 창으로 연다(새 직원 부르기). 셸(cmd·wt)을 거치지 않고 claude.exe 를 바로 띄워
/// 첫 지시에 따옴표·%·; ·줄바꿈이 있어도 명령으로 풀리지 않고 그대로 간다.
/// </summary>
internal static class ClaudeLauncher
{
    /// <summary>claude.exe 를 찾는다: PATH → 네이티브 설치 위치 → npm 설치 안의 실행 파일. 없으면 null.</summary>
    public static string? FindExe(string? path = null, string? home = null)
    {
        path ??= Environment.GetEnvironmentVariable("PATH") ?? "";
        home ??= Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var dirs = path.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(d => d.Trim('"')).Where(Path.IsPathFullyQualified).ToList();
        dirs.Add(Path.Combine(home, ".local", "bin"));
        foreach (var dir in dirs)
        {
            var exe = Path.Combine(dir, "claude.exe");
            if (File.Exists(exe)) return exe;
            if (!File.Exists(Path.Combine(dir, "claude.cmd"))) continue;
            exe = Path.Combine(dir, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
            if (File.Exists(exe)) return exe;
        }
        return null;
    }

    public static ProcessStartInfo StartInfo(string exe, string cwd, string? text)
    {
        var psi = new ProcessStartInfo(exe) { WorkingDirectory = cwd, UseShellExecute = false };
        // 이 프로그램이 Claude 안에서 켜졌으면 새 세션이 자기를 하위 세션으로 알지 않게
        foreach (var name in new[] { "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_CHILD_SESSION" }) psi.Environment.Remove(name);
        if (!string.IsNullOrWhiteSpace(text))
        {
            psi.ArgumentList.Add("--");   // "-" 로 시작하는 글을 옵션으로 읽지 않게
            psi.ArgumentList.Add(text.Trim());
        }
        return psi;
    }
}
