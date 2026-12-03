using System;
using System.IO;
using ClaudeOffice;
using ClaudeOffice.Hooks;
using ClaudeOffice.Mcp;
using ClaudeOffice.Monitoring;

namespace ClaudeOffice.Tests;

public sealed class SecurityTests
{
    [Theory]
    [InlineData("OPENAI_API_KEY=sk-proj-1234567890abcdefghijklmnop", "sk-proj-1234567890")]
    [InlineData("aws_access_key_id=AKIAIOSFODNN7EXAMPLE", "AKIAIOSFODNN7EXAMPLE")]
    [InlineData("token=ghp_1234567890abcdefghijklmnopqrstuvwxyz", "ghp_1234567890")]
    [InlineData("-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA", "BEGIN RSA PRIVATE KEY")]
    public void RedactSecrets_MasksSensitivePatterns(string input, string secretFragment)
    {
        var redacted = TranscriptParser.RedactSecrets(input);
        Assert.NotNull(redacted);
        Assert.DoesNotContain(secretFragment, redacted, StringComparison.Ordinal);
        Assert.Contains("[REDACTED]", redacted, StringComparison.Ordinal);
    }

    [Fact]
    public void RedactSecrets_PreservesNormalText()
    {
        const string normal = "Edited src/ClaudeOffice/Hooks/HookServer.cs (line 42)";
        Assert.Equal(normal, TranscriptParser.RedactSecrets(normal));
        Assert.Null(TranscriptParser.RedactSecrets(null));
    }

    [Theory]
    [InlineData("127.0.0.1", true)]
    [InlineData("127.0.0.1:47821", true)]
    [InlineData("localhost", true)]
    [InlineData("localhost:47821", true)]
    [InlineData("[::1]:47821", true)]
    [InlineData("evil.com", false)]
    [InlineData("127.0.0.1.evil.com:47821", false)]
    [InlineData("192.168.0.10:47821", false)]
    public void HookServer_IsAllowedHost_BlocksDnsRebinding(string host, bool expected)
    {
        Assert.Equal(expected, HookServer.IsAllowedHost(host));
    }

    [Theory]
    [InlineData("http://localhost:3000", true)]
    [InlineData("http://127.0.0.1:8080", true)]
    [InlineData("https://office.local", true)]
    [InlineData("https://evil.com", false)]
    [InlineData("http://localhost.evil.com", false)]
    [InlineData("null", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void HookServer_IsLocalOrigin_RestrictsCorsAndCsrf(string? origin, bool expected)
    {
        Assert.Equal(expected, HookServer.IsLocalOrigin(origin));
    }

    [Fact]
    public void AiPlatformManager_IsAllowedConfigPath_RestrictsToUserJson()
    {
        var userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        Assert.True(AiPlatformManager.IsAllowedConfigPath(Path.Combine(userProfile, ".cursor", "mcp.json")));
        Assert.False(AiPlatformManager.IsAllowedConfigPath(Path.Combine(userProfile, ".cursor", "mcp.exe")));
        Assert.False(AiPlatformManager.IsAllowedConfigPath(@"C:\Windows\System32\drivers\etc\hosts"));
        Assert.False(AiPlatformManager.IsAllowedConfigPath(@"C:\Windows\Temp\evil.json"));
        Assert.False(AiPlatformManager.IsAllowedConfigPath(Path.Combine(userProfile, "..", "..", "Windows", "evil.json")));
        Assert.False(AiPlatformManager.IsAllowedConfigPath(""));
        Assert.False(AiPlatformManager.IsAllowedConfigPath(null));
    }

    [Fact]
    public void Updater_IsAllowedReleaseUrl_BlocksPathTraversalAndForeignHosts()
    {
        const string prefix = "https://github.com/test/repo/releases/download/";
        Assert.True(Updater.IsAllowedReleaseUrl(prefix + "v1.9.53/ClaudeOffice.zip", prefix));
        Assert.False(Updater.IsAllowedReleaseUrl(prefix + "../../../evil/repo/releases/download/v1/x.zip", prefix));
        Assert.False(Updater.IsAllowedReleaseUrl("http://github.com/test/repo/releases/download/v1/x.zip", prefix));
        Assert.False(Updater.IsAllowedReleaseUrl("https://evil.com/test/repo/releases/download/v1/x.zip", prefix));
    }
}
