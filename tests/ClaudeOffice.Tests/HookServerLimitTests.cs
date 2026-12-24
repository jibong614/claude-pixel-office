using System.Net.Http;
using System.Net.Sockets;
using System.Text;
using ClaudeOffice.Hooks;
using ClaudeOffice.Remote;
using Xunit;

namespace ClaudeOffice.Tests;

/// <summary>훅 수신기의 연결 한도: 오래 기다리는 원격 연결은 세지 않고, 토큰을 확인하기 전 연결은 센다.</summary>
[Collection("RemoteHub")]
public class HookServerLimitTests
{
    private const string Notification = "{\"hook_event_name\":\"Notification\",\"session_id\":\"unittest-new\",\"notification_type\":\"permission_prompt\"}";

    private static Task<HttpResponseMessage> Post(HttpClient http, int port, string path, string json, CancellationToken ct)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, $"http://127.0.0.1:{port}{path}")
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json"),
        };
        req.Headers.Add("X-ClaudeOffice-Token", HookSetup.Token);
        return http.SendAsync(req, ct);
    }

    private static async Task<bool> Until(Func<bool> done, int ms = 8000)
    {
        for (var end = Environment.TickCount64 + ms; Environment.TickCount64 < end; await Task.Delay(20))
            if (done()) return true;
        return done();
    }

    [Fact]
    public async Task WaitingSessions_DoNotBlockNewHooks_AndStillGetInstructions()
    {
        const int n = HookServer.MaxConnections + 8;
        RemoteHub.InstalledForTest = true;
        using var cts = new CancellationTokenSource();
        try
        {
            using var srv = new HookServer(null, 0);
            var hub = new RemoteHub(null);
            srv.Remote = hub;
            var got = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
            srv.Received += ev => got.TrySetResult(ev.SessionId);
            srv.Start();
            using var http = new HttpClient();

            // 하나씩 붙인다 — 세션이 한꺼번에 열리는 게 아니라 하나둘 쌓이는 상황
            var waiting = new List<Task<HttpResponseMessage>>();
            for (int i = 0; i < n; i++)
            {
                waiting.Add(Post(http, srv.BoundPort, "/remote/listen", $"{{\"hook_event_name\":\"SessionStart\",\"session_id\":\"unittest-{i}\"}}", cts.Token));
                await Task.Delay(15);
            }
            Assert.DoesNotContain(waiting, t => t.IsCompleted);

            using var res = await Post(http, srv.BoundPort, "/hook", Notification, cts.Token);
            Assert.True(res.IsSuccessStatusCode);
            Assert.Equal("unittest-new", await got.Task.WaitAsync(TimeSpan.FromSeconds(5)));

            // 한도를 넘겨 붙은 마지막 세션에도 지시가 간다
            hub.SayFromPc($"unittest-{n - 1}", "이어서 해 줘");
            using var said = await waiting[^1].WaitAsync(TimeSpan.FromSeconds(5));
            Assert.Contains("이어서 해 줘", await said.Content.ReadAsStringAsync());
        }
        finally
        {
            cts.Cancel();
            RemoteHub.InstalledForTest = null;
        }
    }

    [Fact]
    public async Task SilentConnections_AreStillLimited()
    {
        using var srv = new HookServer(null, 0);
        srv.Start();
        var silent = new List<TcpClient>();
        try
        {
            for (int i = 0; i < HookServer.MaxConnections; i++)
            {
                var c = new TcpClient();
                await c.ConnectAsync("127.0.0.1", srv.BoundPort);
                silent.Add(c);
            }
            using var extra = new TcpClient();
            await extra.ConnectAsync("127.0.0.1", srv.BoundPort);
            // 아무것도 안 보내는 연결이 한도를 채우면 다음 연결은 바로 닫힌다(5초 시간 초과보다 먼저)
            Assert.True(await Until(() => extra.Client.Poll(0, SelectMode.SelectRead) && extra.Available == 0, 2000));
        }
        finally { foreach (var c in silent) c.Dispose(); }
    }
}
