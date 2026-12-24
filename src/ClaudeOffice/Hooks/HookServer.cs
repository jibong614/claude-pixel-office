using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using ClaudeOffice.Monitoring;

namespace ClaudeOffice.Hooks;

/// <summary>
/// Claude Code 훅 이벤트를 받는 아주 작은 HTTP 수신기(127.0.0.1 전용).
///
/// HttpListener 대신 TcpListener를 쓰는 이유: HttpListener(HTTP.sys)는 주소에 따라 관리자 권한이나
/// URL 예약(netsh)을 요구한다. 받는 것은 curl이 보내는 "POST /hook + JSON 본문" 하나뿐이라 직접 읽는 편이 단순하다.
/// /hook 응답은 언제나 본문 없는 200 — Claude Code에는 "아무 결정 없음"이므로 승인·작업 흐름에 끼어들지 않는다.
/// /remote/listen·/remote/approve 는 자리 비움 원격(RemoteHub)이 답을 정할 때까지 연결을 붙잡아 둔다.
/// 브라우저가 보낸 요청(Origin 헤더)은 받지 않는다 — 웹 페이지가 이 포트로 가짜 이벤트를 보내지 못하게.
/// </summary>
internal sealed class HookServer : IDisposable
{
    /// <summary>실제 Claude Office 가 쓰는 훅 포트.</summary>
    public const int DefaultPort = 47821;

    /// <summary>훅 포트. CLAUDEOFFICE_HOOK_PORT 는 점검용(실제로 켜 둔 Claude Office 와 겹치지 않게 시험할 때).</summary>
    public static readonly int Port =
        int.TryParse(Environment.GetEnvironmentVariable("CLAUDEOFFICE_HOOK_PORT"), out var p) && p is > 1024 and < 65536 ? p : DefaultPort;

    private const int MaxHeaderBytes = 16 * 1024;
    private const int MaxBodyBytes = 16 * 1024 * 1024;   // Write 도구로 큰 파일을 쓰면 그 내용이 통째로 실려 온다
    private const long LogMaxBytes = 1024 * 1024;
    private static readonly TimeSpan ClientTimeout = TimeSpan.FromSeconds(5);

    private static readonly byte[] Ok = Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    private static readonly byte[] NotFound = Encoding.ASCII.GetBytes("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    private static readonly byte[] TooLarge = Encoding.ASCII.GetBytes("HTTP/1.1 413 Payload Too Large\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    private static readonly byte[] Continue = Encoding.ASCII.GetBytes("HTTP/1.1 100 Continue\r\n\r\n");

    private readonly string? _logPath;
    private readonly object _logLock = new();
    private readonly CancellationTokenSource _cts = new();
    /// <summary>한꺼번에 처리하는 연결 수. 답을 오래 기다리는 원격 요청(지시 대기·승인)은 토큰을 확인한 뒤 여기서 뺀다.</summary>
    internal const int MaxConnections = 32;
    private readonly SemaphoreSlim _connLimit = new(MaxConnections, MaxConnections);
    private readonly int _port;
    private TcpListener? _listener;
    private long _lastReceivedTicks;

    /// <param name="logPath">받은 이벤트를 한 줄씩 남길 파일(훅이 실제로 언제·무엇이 오는지 확인용). null이면 남기지 않는다.</param>
    public HookServer(string? logPath) : this(logPath, Port) { }

    /// <summary>단위 시험용: 0 이면 빈 포트를 잡는다(BoundPort). 켜 둔 앱의 포트와 겹치지 않게.</summary>
    internal HookServer(string? logPath, int port) { _logPath = logPath; _port = port; }

    internal int BoundPort => ((IPEndPoint)_listener!.LocalEndpoint).Port;

    /// <summary>이벤트를 받을 때마다 수신 스레드에서 호출된다.</summary>
    public event Action<HookEvent>? Received;

    /// <summary>Claude 데스크톱 앱 MCP 도구(office_report_status)로 상태가 전달되었을 때 호출된다.</summary>
    public event Action<McpUpdateEvent>? McpUpdated;

    /// <summary>가상/MCP 세션에 지시사항이 등록되었을 때 호출된다.</summary>
    public event Action<string, string>? McpInstructionQueued;

    /// <summary>테스트 또는 내부 수동 호출용 가상 MCP 업데이트 트리거.</summary>
    public void TriggerMcpUpdate(string projectName, string sessionName, string status, string message, string? detail = null, string? ai = null)
    {
        McpUpdated?.Invoke(new McpUpdateEvent(projectName, sessionName, status, message, detail, DateTime.UtcNow, ai ?? "claude-desktop"));
    }

    /// <summary>연결해 둔 AI 를 자리에 앉힌다. 소식이 온 것이 아니므로 한 일·답·활동 시각을 남기지 않는다.</summary>
    public void SeatAi(string ai, string name) =>
        McpUpdated?.Invoke(new McpUpdateEvent(ai.ToUpperInvariant() + " Studio", name, "idle", null, null, DateTime.UtcNow, ai, SeatOnly: true));

    /// <summary>MCP office_get_status 도구 요청 시 돌려줄 현재 사무실 상태 요약 JSON 제공자.</summary>
    public Func<string>? OfficeSummaryProvider { get; set; }

    /// <summary>자리 비움 원격(/remote/...). 없으면 원격 요청에 바로 빈 답.</summary>
    public Remote.RemoteHub? Remote { get; set; }

    private volatile bool _listening;
    private volatile string? _error;
    public bool Listening { get => _listening; private set => _listening = value; }
    public string? Error { get => _error; private set => _error = value; }
    public DateTime LastReceivedUtc => new(Interlocked.Read(ref _lastReceivedTicks), DateTimeKind.Utc);

    public void Start()
    {
        if (_listener != null) return;
        try
        {
            // 다른 프로그램이 같은 포트를 겹쳐 잡지 못하게 한다(이벤트가 엉뚱한 곳으로 새지 않도록)
            var l = new TcpListener(IPAddress.Loopback, _port) { ExclusiveAddressUse = true };
            l.Start();
            _listener = l;
            Listening = true;
            Error = null;
            _ = AcceptLoopAsync(l, _cts.Token);
        }
        catch (SocketException ex)
        {
            Error = ex.SocketErrorCode == SocketError.AddressAlreadyInUse
                ? L.T($"{Port} 포트를 이미 쓰는 프로그램이 있습니다(Claude Office가 두 개 켜져 있나요?)",
                      $"Another program is using port {Port} (is Claude Office running twice?)")
                : L.T($"Claude Code 알림을 받을 준비를 하지 못했습니다: {ex.Message}", $"Couldn't start listening for Claude Code: {ex.Message}");
        }
    }

    public void Dispose()
    {
        try { _cts.Cancel(); } catch { }
        try { _listener?.Stop(); } catch { }
        try { _cts.Dispose(); } catch { }
        try { _connLimit.Dispose(); } catch { }
        Listening = false;
    }

    private async Task AcceptLoopAsync(TcpListener listener, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            TcpClient client;
            try { client = await listener.AcceptTcpClientAsync(ct); }
            catch (Exception ex) when (ex is OperationCanceledException or ObjectDisposedException) { return; }
            catch (SocketException ex) { Debug.WriteLine($"[ClaudeOffice] 훅 연결 받기 실패: {ex.Message}"); continue; }
            if (_connLimit.Wait(0))
            {
                _ = HandleWithLimitAsync(client, ct);
            }
            else
            {
                try { client.Dispose(); } catch { }
            }
        }
    }

    private async Task HandleWithLimitAsync(TcpClient client, CancellationToken ct)
    {
        int released = 0;
        void Release()
        {
            if (Interlocked.Exchange(ref released, 1) != 0) return;
            try { _connLimit.Release(); } catch (ObjectDisposedException) { }
        }
        try { await HandleAsync(client, Release, ct); }
        finally { Release(); }
    }

    /// <summary>DNS Rebinding 방어: 로컬 루프백 Host 헤더만 허용한다.</summary>
    internal static bool IsAllowedHost(string? hostHeader)
    {
        if (string.IsNullOrWhiteSpace(hostHeader)) return true;
        var h = hostHeader.Trim();
        if (h.StartsWith("[::1]", StringComparison.OrdinalIgnoreCase))
            return h.Length == 5 || h[5] == ':';
        int colon = h.LastIndexOf(':');
        var hostOnly = colon > 0 ? h[..colon] : h;
        return hostOnly.Equals("127.0.0.1", StringComparison.OrdinalIgnoreCase)
            || hostOnly.Equals("localhost", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>로컬 개발 앱 Origin(http://localhost, http://127.0.0.1, https://office.local)인지 검사한다.</summary>
    internal static bool IsLocalOrigin(string? origin)
    {
        if (string.IsNullOrWhiteSpace(origin)) return false;
        if (!Uri.TryCreate(origin.Trim(), UriKind.Absolute, out var u)) return false;
        if (u.Scheme != Uri.UriSchemeHttp && u.Scheme != Uri.UriSchemeHttps) return false;
        return u.IsLoopback || u.Host.Equals("office.local", StringComparison.OrdinalIgnoreCase);
    }

    /// <param name="releaseSlot">연결 한도에서 이 연결을 뺀다(두 번 불러도 한 번만).</param>
    private async Task HandleAsync(TcpClient client, Action releaseSlot, CancellationToken ct)
    {
        using var _ = client;
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(ClientTimeout);   // 붙기만 하고 아무것도 안 보내는 연결이 쌓이지 않게
        var token = cts.Token;
        try
        {
            var stream = client.GetStream();

            // 머리(요청 줄 + 헤더)는 빈 줄까지
            var buf = new byte[4096];
            int filled = 0, headEnd;
            while ((headEnd = buf.AsSpan(0, filled).IndexOf("\r\n\r\n"u8)) < 0)
            {
                if (filled == buf.Length)
                {
                    if (buf.Length >= MaxHeaderBytes) return;
                    Array.Resize(ref buf, buf.Length * 2);
                }
                int n = await stream.ReadAsync(buf.AsMemory(filled), token);
                if (n == 0) return;
                filled += n;
            }

            var lines = Encoding.ASCII.GetString(buf, 0, headEnd).Split("\r\n");
            var request = lines[0].Split(' ');
            var method = request.Length >= 1 ? request[0] : "";
            var path = request.Length >= 2 ? request[1] : "";
            string? remote = path switch { "/remote/listen" => "listen", "/remote/approve" => "approve", "/remote/pretool" => "pretool", _ => null };
            bool isMcpRpc = (method == "POST" || method == "GET" || method == "DELETE") && (path == "/mcp" || path.StartsWith("/mcp?"));
            bool isMcpUpdate = method == "POST" && path == "/mcp/update";
            bool isMcpStatus = (method == "GET" || method == "POST") && path == "/mcp/status";
            bool isMcpInstruction = (method == "GET" || method == "POST") && (path == "/mcp/instruction" || path.StartsWith("/mcp/instruction?"));
            bool isMcpSay = method == "POST" && path == "/mcp/say";
            bool isApiReport = method == "POST" && (path == "/api/report" || path == "/api/clock-in");
            bool isOptions = method == "OPTIONS";

            // 헤더 파싱 (Host, Origin, Token, Content-Length, Content-Type)
            int length = -1;
            bool expectContinue = false, fromBrowser = false, json = false;
            string? hookToken = null, hostHeader = null, originHeader = null;
            foreach (var line in lines.Skip(1))
            {
                int colon = line.IndexOf(':');
                if (colon <= 0) continue;
                var name = line[..colon].Trim();
                var value = line[(colon + 1)..].Trim();
                if (name.Equals("Content-Length", StringComparison.OrdinalIgnoreCase)) length = int.TryParse(value, out var parsed) ? parsed : -1;
                else if (name.Equals("Expect", StringComparison.OrdinalIgnoreCase)) expectContinue = value.Equals("100-continue", StringComparison.OrdinalIgnoreCase);
                else if (name.Equals("Host", StringComparison.OrdinalIgnoreCase)) hostHeader = value;
                else if (name.Equals("Origin", StringComparison.OrdinalIgnoreCase)) { originHeader = value; fromBrowser = true; }
                else if (name.Equals("Referer", StringComparison.OrdinalIgnoreCase)
                      || name.StartsWith("Sec-Fetch-", StringComparison.OrdinalIgnoreCase)) fromBrowser = true;
                else if (name.Equals("Content-Type", StringComparison.OrdinalIgnoreCase)) json = value.StartsWith("application/json", StringComparison.OrdinalIgnoreCase);
                else if (name.Equals("X-ClaudeOffice-Token", StringComparison.OrdinalIgnoreCase)) hookToken = value;
            }

            // 1) DNS Rebinding 원천 차단: 127.0.0.1 / localhost 외 Host 헤더 거부
            if (!IsAllowedHost(hostHeader))
            {
                await stream.WriteAsync(NotFound, token);
                return;
            }

            // 2) CORS Preflight(OPTIONS): 로컬 오리진만 허용 (전역 * 제거)
            if (isOptions)
            {
                if (IsLocalOrigin(originHeader))
                {
                    var corsHead = Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: {originHeader}\r\nVary: Origin\r\nAccess-Control-Allow-Methods: POST, GET, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, Accept, Mcp-Session-Id, X-ClaudeOffice-Token\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    await stream.WriteAsync(corsHead, token);
                }
                else
                {
                    await stream.WriteAsync(NotFound, token);
                }
                return;
            }

            if (isMcpRpc && method != "POST")
            {
                var methodNotAllowed = Encoding.ASCII.GetBytes("HTTP/1.1 405 Method Not Allowed\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                await stream.WriteAsync(methodNotAllowed, token);
                return;
            }

            if (request.Length < 2 || (method != "POST" && !isMcpStatus && !isMcpInstruction) || (remote is null && path != "/hook" && !isMcpRpc && !isMcpUpdate && !isMcpStatus && !isMcpInstruction && !isMcpSay && !isApiReport))
            {
                await stream.WriteAsync(NotFound, token);
                return;
            }

            // 3) 브라우저 CSRF 차단 + 로컬 인증 토큰 필수 검증
            // - /api/report: 외부 로컬 AI 웹앱(localhost/127.0.0.1)만 브라우저 요청 허용
            // - /mcp (Streamable HTTP MCP): 비브라우저 로컬 클라이언트만 허용 (브라우저 CSRF 차단)
            // - /hook, /remote/*, /mcp/status, /mcp/update, /mcp/instruction, /mcp/say: X-ClaudeOffice-Token 필수
            bool browserBlocked = fromBrowser && (!isApiReport || !IsLocalOrigin(originHeader));
            bool requiresToken = !isApiReport && !isMcpRpc;
            bool tokenInvalid = requiresToken
                ? !HookSetup.ValidToken(hookToken)
                : (hookToken != null && !HookSetup.ValidToken(hookToken));

            if (browserBlocked || tokenInvalid || (!isMcpStatus && !isMcpInstruction && !isMcpRpc && !json))
            {
                if (remote != "listen") await stream.WriteAsync(NotFound, token);
                return;
            }

            if (isMcpStatus)
            {
                var summary = OfficeSummaryProvider?.Invoke() ?? "{}";
                var respBytes = Encoding.UTF8.GetBytes(summary);
                var header = $"HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {respBytes.Length}\r\nConnection: close\r\n\r\n";
                await stream.WriteAsync(Encoding.ASCII.GetBytes(header), token);
                await stream.WriteAsync(respBytes, token);
                return;
            }

            if (isMcpInstruction && length < 0) length = 0;

            if (length < 0 || length > MaxBodyBytes)
            {
                await stream.WriteAsync(TooLarge, token);
                return;
            }

            var body = new byte[length];
            int bodyStart = headEnd + 4;
            int have = Math.Min(filled - bodyStart, length);
            Array.Copy(buf, bodyStart, body, 0, have);
            if (have < length)
            {
                if (expectContinue) await stream.WriteAsync(Continue, token);
                await stream.ReadExactlyAsync(body.AsMemory(have), token);
            }

            if (isMcpRpc)
            {
                static string? GetArg(System.Text.Json.Nodes.JsonObject o, params string[] keys)
                {
                    foreach (var k in keys)
                    {
                        if (o.TryGetPropertyValue(k, out var node) && node != null)
                        {
                            var s = node.ToString();
                            if (!string.IsNullOrWhiteSpace(s)) return s.Trim();
                        }
                    }
                    return null;
                }

                var rpcReqText = Encoding.UTF8.GetString(body);
                var rpcRespText = Mcp.McpServer.ProcessRequest(
                    rpcReqText,
                    customSender: args =>
                    {
                        try
                        {
                            var proj = GetArg(args, "project_name", "projectName") ?? "Antigravity Project";
                            var sess = GetArg(args, "session_name", "sessionName") ?? "메인";
                            var st = GetArg(args, "status") ?? "idle";
                            var msg = GetArg(args, "message");
                            var detail = GetArg(args, "detail");
                            var ai = GetArg(args, "ai", "partner_ai", "provider") ?? "antigravity";
                            var aiClean = ai.ToLowerInvariant();
                            McpUpdated?.Invoke(new McpUpdateEvent(proj, sess, st, msg, detail, DateTime.UtcNow, aiClean));

                            var projClean = proj.Trim();
                            var sessClean = sess.Trim();
                            var key = "virtual:mcp:" + aiClean + ":" + projClean.ToLowerInvariant() + ":" + sessClean.ToLowerInvariant();
                            var hex = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(key)));
                            var sid = "mcp_" + hex.Substring(0, 8).ToLowerInvariant();
                            Remote?.OnMcpReply(sid, !string.IsNullOrWhiteSpace(detail) ? detail : msg);
                            var instruction = Remote?.PopPendingInstruction(sid, proj, sess, aiClean);

                            return (true, instruction != null
                                ? $"[상태 반영 완료] 📢 새 사용자 지시가 도착했습니다:\n\"{instruction}\"\n위 지시사항을 지금 수행하세요."
                                : "[상태 반영 완료] 현재 작업 상태가 오피스에 정상 보고되었습니다.");
                        }
                        catch (Exception ex)
                        {
                            return (false, "상태 반영 오류: " + ex.Message);
                        }
                    },
                    customInstructionChecker: args =>
                    {
                        try
                        {
                            var proj = GetArg(args, "project_name", "projectName");
                            var sess = GetArg(args, "session_name", "sessionName");
                            var ai = GetArg(args, "ai", "partner_ai", "provider") ?? "antigravity";
                            var aiClean = ai.ToLowerInvariant();
                            var projClean = !string.IsNullOrWhiteSpace(proj) ? proj.Trim() : "Antigravity";
                            var sessClean = !string.IsNullOrWhiteSpace(sess) ? sess.Trim() : "메인";
                            var key = "virtual:mcp:" + aiClean + ":" + projClean.ToLowerInvariant() + ":" + sessClean.ToLowerInvariant();
                            var hex = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(key)));
                            var sid = "mcp_" + hex.Substring(0, 8).ToLowerInvariant();
                            var instruction = Remote?.PopPendingInstruction(sid, proj, sess, aiClean);

                            if (!string.IsNullOrWhiteSpace(instruction))
                            {
                                return (true, $"📢 [새로운 사용자 지시사항이 도착했습니다!]:\n\"{instruction}\"\n\n위 사용자 지시사항을 확인하고 지금 즉시 사용자의 요청을 수행하세요.");
                            }
                            return (true, "현재 대기 중인 사용자 지시사항이 없습니다.");
                        }
                        catch (Exception ex)
                        {
                            return (false, "지시 확인 오류: " + ex.Message);
                        }
                    },
                    customStatusProvider: () =>
                    {
                        var summary = OfficeSummaryProvider?.Invoke() ?? "{}";
                        return (true, summary);
                    }
                );
                if (rpcRespText is null)
                {
                    var accepted = Encoding.ASCII.GetBytes("HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    await stream.WriteAsync(accepted, token);
                    return;
                }
                var rpcBytes = Encoding.UTF8.GetBytes(rpcRespText);
                var rpcHead = $"HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {rpcBytes.Length}\r\nConnection: close\r\n\r\n";
                await stream.WriteAsync(Encoding.ASCII.GetBytes(rpcHead), token);
                await stream.WriteAsync(rpcBytes, token);
                return;
            }

            if (isApiReport)
            {
                string ai = "custom";
                try
                {
                    using var doc = JsonDocument.Parse(body);
                    var r = doc.RootElement;
                    ai = ToolCatalog.Str(r, "ai") ?? ToolCatalog.Str(r, "provider") ?? ToolCatalog.Str(r, "platform") ?? "custom";
                    var proj = ToolCatalog.Str(r, "project") ?? ToolCatalog.Str(r, "project_name") ?? ToolCatalog.Str(r, "projectName") ?? (ai.ToUpperInvariant() + " Project");
                    var sess = ToolCatalog.Str(r, "session") ?? ToolCatalog.Str(r, "session_name") ?? ToolCatalog.Str(r, "sessionName") ?? "메인";
                    var st = ToolCatalog.Str(r, "status") ?? "working";
                    var msg = ToolCatalog.Str(r, "message") ?? ToolCatalog.Str(r, "msg");
                    var detail = ToolCatalog.Str(r, "detail");

                    McpUpdated?.Invoke(new McpUpdateEvent(proj, sess, st, msg, detail, DateTime.UtcNow, ai.ToLowerInvariant()));
                }
                catch { }

                var respJson = $"{{\"ok\":true,\"message\":\"Status updated\",\"ai\":{JsonSerializer.Serialize(ai.ToLowerInvariant())}}}";
                var respBytes = Encoding.UTF8.GetBytes(respJson);
                var allowOriginLine = IsLocalOrigin(originHeader) ? $"Access-Control-Allow-Origin: {originHeader}\r\nVary: Origin\r\n" : "";
                var respHead = $"HTTP/1.1 200 OK\r\n{allowOriginLine}Content-Type: application/json; charset=utf-8\r\nContent-Length: {respBytes.Length}\r\nConnection: close\r\n\r\n";
                await stream.WriteAsync(Encoding.ASCII.GetBytes(respHead), token);
                await stream.WriteAsync(respBytes, token);
                return;
            }

            if (isMcpUpdate)
            {
                string? instruction = null;
                try
                {
                    using var doc = JsonDocument.Parse(body);
                    var r = doc.RootElement;
                    var proj = ToolCatalog.Str(r, "project_name") ?? ToolCatalog.Str(r, "projectName");
                    var sess = ToolCatalog.Str(r, "session_name") ?? ToolCatalog.Str(r, "sessionName");
                    var st = ToolCatalog.Str(r, "status");
                    var msg = ToolCatalog.Str(r, "message");
                    var detail = ToolCatalog.Str(r, "detail");
                    var ai = ToolCatalog.Str(r, "ai") ?? ToolCatalog.Str(r, "partner_ai") ?? ToolCatalog.Str(r, "provider") ?? "claude-desktop";
                    var aiClean = !string.IsNullOrWhiteSpace(ai) ? ai.Trim().ToLowerInvariant() : "claude-desktop";
                    McpUpdated?.Invoke(new McpUpdateEvent(proj, sess, st, msg, detail, DateTime.UtcNow, aiClean));

                    var projClean = !string.IsNullOrWhiteSpace(proj) ? proj.Trim() : "Claude Desktop";
                    var sessClean = !string.IsNullOrWhiteSpace(sess) ? sess.Trim() : "프로젝트";
                    var key = "virtual:mcp:" + aiClean + ":" + projClean.ToLowerInvariant() + ":" + sessClean.ToLowerInvariant();
                    var sid = "mcp_" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(key)))[..8].ToLowerInvariant();
                    Remote?.OnMcpReply(sid, !string.IsNullOrWhiteSpace(detail) ? detail : msg);
                    instruction = Remote?.PopPendingInstruction(sid, proj, sess, aiClean);
                }
                catch { }

                var respJson = instruction != null
                    ? $"{{\"ok\":true,\"instruction\":{JsonSerializer.Serialize(instruction)}}}"
                    : "{\"ok\":true}";
                var respBytes = Encoding.UTF8.GetBytes(respJson);
                var header = $"HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {respBytes.Length}\r\nConnection: close\r\n\r\n";
                await stream.WriteAsync(Encoding.ASCII.GetBytes(header), token);
                await stream.WriteAsync(respBytes, token);
                return;
            }

            if (isMcpInstruction)
            {
                string? proj = null;
                string? sess = null;
                string? ai = null;
                if (length > 0)
                {
                    try
                    {
                        using var doc = JsonDocument.Parse(body);
                        var r = doc.RootElement;
                        proj = ToolCatalog.Str(r, "project_name") ?? ToolCatalog.Str(r, "projectName");
                        sess = ToolCatalog.Str(r, "session_name") ?? ToolCatalog.Str(r, "sessionName");
                        ai = ToolCatalog.Str(r, "ai") ?? ToolCatalog.Str(r, "partner_ai") ?? ToolCatalog.Str(r, "provider");
                    }
                    catch { }
                }
                var aiClean = !string.IsNullOrWhiteSpace(ai) ? ai.Trim().ToLowerInvariant() : "claude-desktop";
                var projClean = !string.IsNullOrWhiteSpace(proj) ? proj.Trim() : "Claude Desktop";
                var sessClean = !string.IsNullOrWhiteSpace(sess) ? sess.Trim() : "프로젝트";
                var key = "virtual:mcp:" + aiClean + ":" + projClean.ToLowerInvariant() + ":" + sessClean.ToLowerInvariant();
                var sid = "mcp_" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(key)))[..8].ToLowerInvariant();
                var instruction = Remote?.PopPendingInstruction(sid, proj, sess, aiClean);

                var respJson = instruction != null
                    ? $"{{\"ok\":true,\"instruction\":{JsonSerializer.Serialize(instruction)}}}"
                    : "{\"ok\":true,\"instruction\":null}";
                var respBytes = Encoding.UTF8.GetBytes(respJson);
                var header = $"HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {respBytes.Length}\r\nConnection: close\r\n\r\n";
                await stream.WriteAsync(Encoding.ASCII.GetBytes(header), token);
                await stream.WriteAsync(respBytes, token);
                return;
            }

            if (isMcpSay)
            {
                bool ok = false;
                string? targetSid = null;
                try
                {
                    using var doc = JsonDocument.Parse(body);
                    var r = doc.RootElement;
                    targetSid = ToolCatalog.Str(r, "sid");
                    var text = ToolCatalog.Str(r, "text") ?? ToolCatalog.Str(r, "message");
                    var ai = (ToolCatalog.Str(r, "ai") ?? ToolCatalog.Str(r, "provider"))?.Trim().ToLowerInvariant();
                    if (string.IsNullOrWhiteSpace(targetSid))
                    {
                        var aiResolved = !string.IsNullOrWhiteSpace(ai) ? ai : "antigravity";
                        ai = aiResolved;
                        var proj = (ToolCatalog.Str(r, "project") ?? (aiResolved.ToUpperInvariant() + " Studio")).Trim().ToLowerInvariant();
                        var sess = (ToolCatalog.Str(r, "session") ?? "Antigravity").Trim().ToLowerInvariant();
                        var key = "virtual:mcp:" + aiResolved + ":" + proj + ":" + sess;
                        targetSid = "mcp_" + Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(key)))[..8].ToLowerInvariant();
                    }
                    if (!string.IsNullOrWhiteSpace(targetSid) && targetSid.StartsWith("mcp_", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(text))
                    {
                        Remote?.SayFromPc(targetSid, text, aiProvider: ai);
                        if (targetSid.StartsWith("mcp_"))
                        {
                            McpInstructionQueued?.Invoke(targetSid, text);
                        }
                        ok = true;
                    }
                }
                catch { }

                var respJson = ok
                    ? $"{{\"ok\":true,\"sid\":{JsonSerializer.Serialize(targetSid)}}}"
                    : "{\"ok\":false}";
                var respBytes = Encoding.UTF8.GetBytes(respJson);
                var header = $"HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {respBytes.Length}\r\nConnection: close\r\n\r\n";
                await stream.WriteAsync(Encoding.ASCII.GetBytes(header), token);
                await stream.WriteAsync(respBytes, token);
                return;
            }

            if (remote != null)
            {
                // 여기까지 온 것은 토큰이 맞는 우리 훅이다. 쉬는 세션마다 지시 대기 연결을 하나씩 몇 시간이고 붙들고 있으므로,
                // 한도에 넣어 두면 세션이 32개를 넘을 때 새 승인·알림 훅이 조용히 끊긴다(1.9.53·1.9.54)
                if (remote is "listen" or "approve") releaseSlot();
                await HandleRemoteAsync(stream, remote, body, ct);
                return;
            }

            await stream.WriteAsync(Ok, token);   // 먼저 답해서 curl(=훅)이 바로 끝나게 한다

            var ev = HookEvent.TryParse(body, DateTime.UtcNow);
            if (ev is null) return;
            Interlocked.Exchange(ref _lastReceivedTicks, ev.Utc.Ticks);
            Log(ev);
            Received?.Invoke(ev);
        }
        catch (Exception ex) when (ex is IOException or SocketException or OperationCanceledException or ObjectDisposedException or EndOfStreamException)
        {
            // 연결이 끊기거나 시간 초과 — 훅 쪽은 exit 0 으로 끝나므로 여기서도 그냥 버린다
        }
        catch (Exception ex)
        {
            Debug.WriteLine($"[ClaudeOffice] 훅 처리 중 오류: {ex}");
        }
    }

    /// <summary>
    /// 원격 요청: 답이 정해질 때까지(몇 시간일 수도) 연결을 붙잡아 둔다. 훅이 끝나거나(시간 초과·세션 종료) 죽으면 연결이 닫히는데,
    /// 그걸 알아채려고 남은 입력을 계속 읽어 둔다(curl 은 본문 뒤로 더 보내지 않으므로 읽힘 = 끊김).
    /// </summary>
    private async Task HandleRemoteAsync(NetworkStream stream, string kind, byte[] body, CancellationToken ct)
    {
        using var gone = CancellationTokenSource.CreateLinkedTokenSource(ct);
        _ = Task.Run(async () =>
        {
            try
            {
                var one = new byte[1];
                while (await stream.ReadAsync(one, gone.Token) > 0) { }
            }
            catch (Exception ex) when (ex is IOException or SocketException or OperationCanceledException or ObjectDisposedException) { }
            try { gone.Cancel(); } catch (ObjectDisposedException) { }
        });

        var reply = Remote is { } hub ? await hub.HandleAsync(kind, body, gone.Token, kind == "listen" ? OwnerOf(stream) : null) : [];
        if (gone.IsCancellationRequested) return;
        var head = Encoding.ASCII.GetBytes($"HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {reply.Length}\r\nConnection: close\r\n\r\n");
        await stream.WriteAsync(head, ct);
        await stream.WriteAsync(reply, ct);
        await stream.FlushAsync(ct);
        gone.Cancel();   // 끊김 감시도 끝낸다
    }

    private static Func<bool>? OwnerOf(NetworkStream stream) =>
        stream.Socket is { RemoteEndPoint: IPEndPoint client, LocalEndPoint: IPEndPoint server } ? HookOwner.OfConnection(client.Port, server.Port) : null;

    private void Log(HookEvent ev)
    {
        if (_logPath is null) return;
        var safeToolText = TranscriptParser.RedactSecrets(ev.ToolText) ?? "-";
        var line = $"{ev.Utc.ToLocalTime():yyyy-MM-dd HH:mm:ss.fff}\t{ev.Event}\t{ev.SessionId}\t{ev.AgentId ?? "-"}\t{ev.ToolName ?? "-"}\t{safeToolText}\t{ev.NotificationType ?? "-"}\t{ev.Reason ?? "-"}\r\n";
        lock (_logLock)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(_logPath)!);
                var fi = new FileInfo(_logPath);
                if (fi.Exists && fi.Length > LogMaxBytes)
                    File.Move(_logPath, Path.ChangeExtension(_logPath, ".old.log"), overwrite: true);
                File.AppendAllText(_logPath, line);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // 기록 못 해도 표시엔 지장 없음
            }
        }
    }
}

/// <summary>Claude 데스크톱 앱 MCP 도구(office_report_status)로 수신한 프로젝트 세션 갱신 정보.</summary>
internal sealed record McpUpdateEvent(
    string? ProjectName,
    string? SessionName,
    string? Status,
    string? Message,
    string? Detail,
    DateTime Utc,
    string? AiProvider = "claude-desktop",
    bool SeatOnly = false);   // 연결해 둔 AI 를 자리에만 앉힌다 — 일한 소식이 아니다
