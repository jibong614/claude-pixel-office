using System.Diagnostics;
using System.IO;
using System.Text.Json;
using System.Windows;
using ClaudeOffice.Cloud;
using ClaudeOffice.Hooks;
using ClaudeOffice.Monitoring;
using ClaudeOffice.Remote;
using Microsoft.Web.WebView2.Core;

namespace ClaudeOffice;

/// <summary>
/// 사무실 화면(wwwroot/index.html)을 WebView2로 띄우고, 감시기가 만든 스냅샷을 화면에 넘긴다.
///   C# → 화면 : PostWebMessageAsJson(스냅샷 | {type:"cloud"} 휴대폰 연결 상태 | {type:"remote"} 휴대폰 지시·승인 상태 | {type:"app"} app.json 설정·새 버전
///               | {type:"share"} 저장해 둔 사무실 이름·별명·메모 | {type:"select", id} 이 직원을 열기 | {type:"reset"} 설정 초기화)
///   화면 → C# : { cmd: "ready" | "topmost" | "hooks" | "window" | "share" | "cloud-enable" | "cloud-rekey" | "cloud-phone-edit" | "app-setting"
///               | "notify-test" | "update-check" | "update-install" | "open-url" | "open-folder" | "open-data-dir" | "widget" | "pet" | … , ... }
///               "cloud-setup" 은 점검 도구 전용(가짜 무료 서버에 잇기).
/// </summary>
public partial class MainWindow : Window
{
    private const string VirtualHost = "office.local";

    private readonly TranscriptWatcher _watcher = new(TranscriptWatcher.DefaultRoot());
    private readonly HookServer _hooks = new(Path.Combine(App.DataDir, "hooks.log"));
    private readonly CloudSync _cloud = new(App.DataDir);
    private readonly Notifier _notifier = new();
    private readonly UpdateChecker _updates = new();
    private readonly Updater _updater = new();
    private readonly RemoteHub _remote = new(Path.Combine(App.DataDir, "remote.log"));
    private bool _awayByLock;         // 화면 잠금으로 켠 자리 비움(잠금을 풀면 끈다)
    private bool _locked;             // Windows 화면이 잠겨 있음
    private bool _leftWhileAway;      // 자리 비움 중에 PC 가 한동안 비어 있었음 → 그 뒤 입력이 오면 "돌아옴"
    private readonly System.Windows.Threading.DispatcherTimer _presence = new() { Interval = TimeSpan.FromSeconds(2) };
    private readonly TrayIcon? _tray;
    private WidgetWindow? _widgetWindow;
    private SettingsWindow? _settingsWindow;
    private bool _pageReady;
    private bool _exiting, _cleanedUp;
    private string? _pendingSelect;   // 알림을 눌러 창을 열었는데 화면이 아직 준비 중이면, 준비되는 대로 그 직원을 연다
    private string? _pendingSettings;

    // 사무실 이름·별명·메모 — 화면(localStorage)이 원본이고 데이터 폴더 share.json 에 사본을 둔다.
    // 창을 띄우지 않고 시작해도 휴대폰·알림에 별명이 보이고, 화면 저장소가 지워져도 되살릴 수 있게.
    private static string SharePath => Path.Combine(App.DataDir, "share.json");
    private readonly object _shareLock = new();
    private Dictionary<string, string> _nicks = new(StringComparer.Ordinal);
    private Dictionary<string, long> _seen = new(StringComparer.Ordinal);   // 결재함에서 확인한 시각(화면이 share 로 알려 준다)
    private long _reviewFrom = long.MaxValue;   // 이 시각 전에 끝난 일은 결재 대기로 세지 않는다. 화면이 알려 주기 전에는 아무것도 세지 않음
    private System.Threading.Timer? _noticeTimer;

    public MainWindow()
    {
        InitializeComponent();
        ApplyAppIcon();
        Title = WithVersion("Claude Office");   // 화면이 뜨기 전에도 버전이 보이게

        if (App.Offscreen)
        {
            // 점검 도구용: 화면 밖에, 포커스·작업표시줄 없이(작업 중인 사람 앞에 불쑥 뜨지 않게)
            WindowStartupLocation = WindowStartupLocation.Manual;
            Left = -20000;
            Top = -20000;
            ShowActivated = false;
            ShowInTaskbar = false;
        }
        else if (!App.DemoMode)
        {
            RestorePlacement();
        }

        // 오피스 모드는 산책을 쓰지 않는다(화면이 막는다). 예전 판이 남긴 "오피스 + 산책" 설정은 미니위젯으로 —
        // 그대로 두면 위젯 창이 산책 크기로 떠서 지시 칸·보내기 단추가 잘린다
        if (!App.DemoMode && App.Settings.AppMode == "office" && App.Settings.PetWalk)
        {
            App.Settings.PetWalk = false;
            TrySaveSettings();
        }

        // 알림 영역 🧑‍💻 아이콘 — 견본·점검용(화면 밖) 실행에서는 만들지 않는다(사용자 알림 영역을 어지럽히지 않게)
        if (!App.DemoMode && !App.Offscreen)
        {
            _tray = new TrayIcon(
                ShowFromTray,
                sid => { ShowFromTray(); SelectSession(sid); },
                ShowLargeView,
                ShowCompactView,
                TurnOffPet,
                TurnOnPetNormal,
                TurnOnPetIsland,
                TurnOnPetWalk,
                () => OpenSettingsWindow(),
                ExitApp,
                () => ShowMcpGuideWindow());
            _tray.SetText(Title);
            _tray.SetViewMode(App.Settings.Widget);
            _tray.SetPetMode(!App.Settings.Pet ? TrayIcon.PetTrayMode.None
                : App.Settings.PetIsland ? TrayIcon.PetTrayMode.Island
                : App.Settings.PetWalk ? TrayIcon.PetTrayMode.Walk
                : TrayIcon.PetTrayMode.Normal);
            _tray.SetWalkAllowed(App.Settings.AppMode != "office");
            if (App.Updated)
                _tray.Notify(L.T($"{App.Version} 버전으로 업데이트했어요", $"Updated to {App.Version}"),
                             L.T("바뀐 내용은 ⚙️ → 정보 → 버전에서 GitHub 릴리스로", "See what's new: ⚙️ → About → Version (GitHub release)"),
                             silent: true, onClick: ShowFromTray);
        }

        IsVisibleChanged += (_, _) =>
        {
            if (!App.Offscreen && _pageReady)
                Web.CoreWebView2?.PostWebMessageAsJson(IsVisible ? "{\"type\":\"visible\",\"value\":true}" : "{\"type\":\"visible\",\"value\":false}");
        };
        Loaded += OnLoaded;   // 숨긴 채 시작하면 처음 열 때 불린다(화면 WebView2 는 그때 준비)
        Closing += (_, e) =>
        {
            SavePlacement();
            // ✕ = 숨기기(설정). 정말 끝내는 건 알림 영역 메뉴 "끝내기"·Windows 종료·--exit
            if (_exiting || App.DemoMode || !App.Settings.CloseToTray) return;
            e.Cancel = true;
            Hide();
            _tray?.HintOnce();
        };
        Closed += (_, _) => Cleanup();

        if (!App.DemoMode) StartMonitoring();
    }

    /// <summary>자동 실행이거나 "시작 시 작업표시줄로"면 창을 띄우지 않고 알림 영역에만 둔다.</summary>
    public bool StartHidden => !App.DemoMode && (App.AutoStarted || App.Settings.StartMinimized);

    /// <summary>알림 영역 아이콘·다시 실행(중복 실행)으로 창을 연다.</summary>
    public void ShowFromTray()
    {
        Show();
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        if (!App.Offscreen) Activate();   // 점검용 화면 밖 창은 포커스를 가져가지 않는다
    }

    /// <summary>숨기지 말고 정말 끝낼 준비(Windows 종료 등).</summary>
    public void PrepareExit() => _exiting = true;

    /// <summary>완전히 끝낸다 — 휴대폰에 "PC에서 꺼짐"을 남기고 감시를 멈춘다.</summary>
    public void ExitApp()
    {
        PrepareExit();
        Cleanup();   // 한 번도 띄우지 않은 창은 닫아도 Closed 가 안 올 수 있어 직접 정리(여기서 Shutdown 도 부른다)
        Close();
        Environment.Exit(0);
    }

    private void Cleanup()
    {
        if (_cleanedUp) return;
        _cleanedUp = true;
        if (IsVisible) SavePlacement();
        _widgetWindow?.CloseForce();
        _widgetWindow = null;
        _settingsWindow?.CloseForce();
        _settingsWindow = null;
        Microsoft.Win32.SystemEvents.SessionSwitch -= OnSessionSwitch;
        _presence.Stop();
        _noticeTimer?.Dispose();
        _watcher.Dispose();
        _hooks.Dispose();
        RemoteHub.ClearAllStopFlags();   // 꺼진 뒤 남은 중단 표시가 다음 대화의 첫 도구를 막지 않게
        _updates.Dispose();
        _cloud.Dispose();                              // 올리기 루프를 먼저 멈춘다(생존 신호가 "꺼짐"을 덮어쓰지 않게)
        _cloud.SendOffline(TimeSpan.FromSeconds(3));   // 휴대폰에 1분 반을 기다리지 않고 바로 "꺼짐"
        _tray?.Dispose();
        _nativeBigIcon?.Dispose();
        _nativeSmallIcon?.Dispose();
        TerminateSiblingMcpProcesses();
        Application.Current.Shutdown();
    }

    /// <summary>
    /// 사용자가 트레이에서 '끝내기'를 눌렀을 때, 외부 AI 클라이언트(Antigravity, Claude 등)가
    /// 백그라운드 stdio 통신용으로 띄워 둔 ClaudeOffice.exe --mcp 보조 프로세스까지 함께 종료하여
    /// 작업 관리자에 찌꺼기 프로세스가 남지 않도록 깨끗이 정리한다.
    /// </summary>
    private static void TerminateSiblingMcpProcesses()
    {
        try
        {
            var selfPid = Environment.ProcessId;
            foreach (var p in Process.GetProcessesByName("ClaudeOffice"))
            {
                if (p.Id == selfPid) continue;
                try
                {
                    p.Kill(true);
                    p.WaitForExit(1000);
                }
                catch { }
                finally
                {
                    p.Dispose();
                }
            }
        }
        catch { }
    }

    /// <summary>
    /// 대화 기록 감시·훅 수신·휴대폰 보기 업로드. 화면(WebView2)과 상관없이 돌아야 하므로
    /// 창이 그려지기를 기다리지 않고 바로 시작한다(작업표시줄로 내려 둔 채 켜도 휴대폰에는 올라가게).
    /// </summary>
    private void StartMonitoring()
    {
        // 저장해 둔 사무실 이름·별명·메모(창을 띄우기 전부터 휴대폰·알림에 쓴다)
        if (LoadShare() is { } share) ApplyShare(share);

        // 사용자가 명시적으로 연결을 끄지 않은 한, 기본값으로 항상 Claude Code 와 자동 연결 보장
        if (!App.DemoMode && !App.Settings.HooksDisabledByUser)
        {
            try
            {
                HookSetup.EnsureConnected();   // 없거나 반쪽이면 넣고, 옛 명령이면 바꾼다(점검용 포트 앱은 남의 줄을 건드리지 않음)

                // MCP 설정은 사용자가 설정 창에서 명시적으로 연동할 때만 설치하도록 하여 불필요한 백그라운드 프로세스 생성을 방지한다.
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidDataException) { }
        }

        // 훅이 설정에 없어도 수신기는 켜 둔다(가볍고, 🔔로 연결하면 바로 받기 시작한다)
        if (!App.DemoMode) RemoteHub.ClearAllStopFlags();   // 지난번에 남은 중단 표시(정전 등으로 못 지운 것)
        _remote.SetPet(App.Settings.Pet, App.Settings.PetSessionId);
        _hooks.Remote = _remote;
        _hooks.Received += ev => { if (ev.Event == "SessionEnd") _remote.OnSessionEnd(ev.SessionId); };
        _remote.InstructionReceivedForExternalAi += (sid, text) =>
        {
            _remote.Log("external-event", sid, text);
            Dispatcher.BeginInvoke(async () =>
            {
                _remote.Log("external-begin", sid, text);
                _watcher.ApplyVirtualInstruction(sid, text);
                await DeliverToExternalAiWindowAsync(sid, text);
            });
        };
        _watcher.Remote = _remote;
        _hooks.Start();
        _watcher.AttachHooks(_hooks);
        _watcher.SnapshotChanged += json =>
        {
            _remote.SettleApprovals(_watcher.States);
            _cloud.OnSnapshot(json);   // 휴대폰 보기를 켰으면 암호화해 올린다(꺼져 있으면 아무것도 안 함)
            var notices = CheckNotices(json);
            int waitCount = 0;
            string? firstWaitId = null, firstWaitName = null;
            try { (waitCount, firstWaitId, firstWaitName) = ParseWaitingInfo(json); }
            catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException) { }
            Dispatcher.InvokeAsync(() =>
            {
                Post(json);
                _tray?.SetWaiting(waitCount, firstWaitId, firstWaitName);
                ShowNotices(notices);
            });
        };
        // 모두 조용하면 스냅샷이 새로 나오지 않는다 — "오래 기다림"은 시계로 따로 본다
        _noticeTimer = new System.Threading.Timer(_ =>
        {
            _remote.SweepStopFlags(DateTime.UtcNow);
            _remote.SweepListeners();
            if (_watcher.LastSnapshot is not { } last) return;
            Dispatcher.InvokeAsync(SendDueSays);
            var notices = CheckNotices(last, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            if (notices.Count > 0) Dispatcher.InvokeAsync(() => ShowNotices(notices));
        }, null, TimeSpan.FromSeconds(15), TimeSpan.FromSeconds(15));
        _cloud.StatusChanged += json => Dispatcher.InvokeAsync(() => Post(json));
        _cloud.NotesFromPhone += edits => Dispatcher.InvokeAsync(() => ApplyPhoneEdits(edits));
        _cloud.RemoteFromPhone += _remote.FromPhone;
        _remote.StopRequested += sid => Dispatcher.InvokeAsync(() => StopSession(sid));
        _remote.SetPet(App.Settings.Pet, App.Settings.PetSessionId);
        _remote.Changed += OnRemoteChanged;
        _remote.Schedule = _schedule;
        _remote.ScheduleChanged += () => Dispatcher.InvokeAsync(SendSchedule);
        OnRemoteChanged();
        Microsoft.Win32.SystemEvents.SessionSwitch += OnSessionSwitch;
        if (!App.DemoMode)
        {
            _presence.Tick += (_, _) => CheckPresence();
            _presence.Start();
        }
        _cloud.SetLanguage(L.Code);   // 휴대폰도 PC와 같은 언어로
        _cloud.Start();
        if (!App.DemoMode)
        {
            _watcher.Ledger = _year;
            _watcher.Habits = _habits;
            _ = Task.Run(_year.Preload);
            _ = Task.Run(_habits.Preload);
        }
        _watcher.Start();
        StartYearLedger();
        EnsureConfiguredAiPlatformsClockedIn();

        _updates.Checked += () => Dispatcher.InvokeAsync(OnUpdateChecked);
        _updater.Changed += () => Dispatcher.InvokeAsync(() => Post(AppSettingsJson()));   // 받는 중 진행률
        _updates.SetInterval(TimeSpan.FromHours(App.Settings.UpdateIntervalHours));
        _updates.Start();

        if (App.Settings.Pet) ApplyWidgetWindow();
    }

    // ───────────────────────── 알림 ─────────────────────────

    private string NameOf(string id, string name)
    {
        lock (_shareLock) return _nicks.TryGetValue(id, out var nick) ? nick : name;
    }

    private long SeenAt(string id)
    {
        lock (_shareLock) return Math.Max(_reviewFrom, _seen.GetValueOrDefault(id));
    }

    private List<Notice> CheckNotices(string json, long? at = null)
    {
        try { return _notifier.OnSnapshot(json, NameOf, SeenAt, at); }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException) { return []; }
    }

    // ───────────────────────── ⏰ 예약 지시 ─────────────────────────

    private readonly SaySchedule _schedule = new(Path.Combine(App.DataDir, "schedule.json"));

    private void SendSchedule() => PostChat(new { type = "schedule", items = _schedule.Items });

    /// <summary>PC 에서 예약이 바뀜 — 이 화면과 휴대폰 둘 다에.</summary>
    private void ScheduleChanged()
    {
        SendSchedule();
        OnRemoteChanged();
    }

    /// <summary>지금 화면에 보이는 그 세션의 값 하나(act·entry …). 없으면 null.</summary>
    private string? SnapshotValue(string sid, string key)
    {
        if (_watcher.LastSnapshot is not { } snap) return null;
        try
        {
            using var doc = JsonDocument.Parse(snap);
            foreach (var s in doc.RootElement.GetProperty("sessions").EnumerateArray())
                if (s.GetProperty("id").GetString() == sid)
                    return s.TryGetProperty(key, out var v) ? v.GetString() : null;
        }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException) { }
        return null;
    }

    /// <summary>PC 화면에서 보낸 지시(상세·대화방·미니위젯·예약).</summary>
    private void SayFromScreen(string sid, string text, int max)
    {
        var entry = SnapshotValue(sid, "entry");
        if (!_remote.SayFromPc(sid, text, max, entry))
        {
            PostChat(new { type = "toast", icon = "⚠️", duration = 5000, msg = L.T("밀린 지시가 5개라 더 맡지 못했어요. 전달된 뒤에 다시 보내 주세요", "Already holding 5 instructions. Send it again after they are delivered") });
            return;
        }
        if (!sid.StartsWith("mcp_")) return;
        _remote.RegisterMcpSession(sid, entry);
        _watcher.ApplyVirtualInstruction(sid, text);
        _ = DeliverToExternalAiWindowAsync(sid, text);
    }

    /// <summary>때가 된 예약 지시를 보내고 결과를 알린다. 세션이 없거나 때를 많이 놓쳤으면 보내지 않고 목록에 남긴다.</summary>
    private void SendDueSays()
    {
        if (App.DemoMode) return;
        var due = _schedule.TakeDue(DateTimeOffset.UtcNow, sid =>
            sid.StartsWith("mcp_") ? (SnapshotValue(sid, "act") is null ? "gone" : null)
            : !RemoteHub.Installed ? "off"
            : _remote.IsListening(sid) ? null
            : _remote.IsClosed(sid) || SnapshotValue(sid, "act") is null or "away" ? "gone" : null);
        if (due.Count == 0) return;
        var notices = new List<Notice>();
        foreach (var x in due)
        {
            bool now = x.Sid.StartsWith("mcp_") || _remote.IsListening(x.Sid);
            var name = NameOf(x.Sid, SnapshotValue(x.Sid, "name") ?? L.T("직원", "Employee"));
            if (x.Fail is null) SayFromScreen(x.Sid, x.Text, RemoteHub.MaxText);
            var title = x.Fail != null ? L.T($"⏰ {name} — 예약한 지시를 못 보냈어요", $"⏰ {name} — Scheduled instruction not sent")
                : now ? L.T($"⏰ {name} — 예약한 지시를 보냈어요", $"⏰ {name} — Scheduled instruction sent")
                : L.T($"⏰ {name} — 예약한 지시를 맡아 뒀어요", $"⏰ {name} — Scheduled instruction is held");
            var why = x.Fail switch
            {
                "late" => L.T("그때 PC나 Claude Office가 꺼져 있었어요. ", "The PC or Claude Office was off at that time. "),
                "gone" => L.T("그 세션이 닫혀 있어요. ", "That session is closed. "),
                "off" => L.T("Claude Code와 연결이 꺼져 있어요. ", "Claude Code is not connected. "),
                _ => now ? "" : L.T("그 창에서 한 번 답을 마치면 전달돼요. ", "It is delivered after the next answer in its window. "),
            };
            var body = why + (x.Text.Length > 80 ? x.Text[..80] + "…" : x.Text);
            notices.Add(new Notice(title, body, x.Sid));
            PostChat(new { type = "toast", icon = "⏰", duration = 6000, msg = title[2..] + " · " + body });
        }
        ScheduleChanged();
        ShowNotices(notices);
    }

    private void ShowNotices(List<Notice> notices)
    {
        foreach (var n in notices)
        {
            ShowNotice(n);
            var kind = n.Title.Contains('✅') || n.Title.Contains("📋", StringComparison.Ordinal) ? "done" : "ask";
            Post(JsonSerializer.Serialize(new { type = "sound", kind }));
        }
    }

    private (int Count, string? FirstId, string? FirstName) ParseWaitingInfo(string json)
    {
        using var doc = JsonDocument.Parse(json);
        if (!doc.RootElement.TryGetProperty("sessions", out var sessions) || sessions.ValueKind != JsonValueKind.Array)
            return (0, null, null);
        int count = 0;
        string? firstId = null, firstName = null;
        foreach (var e in sessions.EnumerateArray())
        {
            var act = e.TryGetProperty("act", out var a) ? a.GetString() : null;
            if (act is not ("waiting" or "asking" or "failed")) continue;
            count++;
            if (firstId is null)
            {
                firstId = e.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                var rawName = e.TryGetProperty("name", out var nmEl) ? nmEl.GetString() ?? "" : "";
                firstName = firstId != null ? NameOf(firstId, rawName) : rawName;
            }
        }
        return (count, firstId, firstName);
    }

    /// <summary>PC 알림을 띄운다 — 창을 보고 있거나 방해 금지 시간이면 띄우지 않는다. 누르면 창을 열고 그 직원을 보여 준다.</summary>
    private void ShowNotice(Notice n)
    {
        if (_tray is null) return;
        if (IsVisible && IsActive && WindowState != WindowState.Minimized) return;
        if (App.Settings.InQuietHours(DateTime.Now)) return;
        _tray.Notify(n.Title, n.Text, silent: !App.Settings.NotifySound, onClick: () =>
        {
            ShowFromTray();
            if (n.SessionId != null) SelectSession(n.SessionId);
        });
    }

    private void SelectSession(string id)
    {
        if (_pageReady) Web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "select", id }));
        else _pendingSelect = id;
    }

    private async void OnUpdateChecked()
    {
        Post(AppSettingsJson());
        if (!_updates.IsNewer || _updater.State is "downloading" or "installing") return;

        bool canInstall = CanInstallUpdate();
        if (!canInstall)
        {
            if (_updates.Latest == App.Settings.UpdateNotified) return;
            App.Settings.UpdateNotified = _updates.Latest;
            TrySaveSettings();
            _tray?.Notify(L.T($"새 버전 {_updates.Latest} 이 나왔어요", $"Version {_updates.Latest} is out"),
                         L.T($"지금은 {App.Version} — 누르면 내려받는 페이지가 열립니다", $"You have {App.Version} — click to open the download page"),
                         silent: true, onClick: () => OpenUrl(_updates.Url));
            return;
        }

        // 새 버전 발견 시 묻지 않고 토스트 표시 후 백그라운드 자동 업데이트 진행
        if (_updates.Latest == App.Settings.UpdateNotified) return;
        App.Settings.UpdateNotified = _updates.Latest;
        TrySaveSettings();

        string toastMsg = L.T(
            $"최신 버전 업데이트가 발견되었습니다. 빌드({_updates.Latest})으로 자동 업데이트 진행 중입니다...",
            $"New version found. Automatically updating to build ({_updates.Latest})...");

        Post(JsonSerializer.Serialize(new { type = "toast", msg = toastMsg, icon = "🚀", duration = 8000 }));
        _tray?.Notify(L.T("새 버전 자동 업데이트", "Automatic Update"), toastMsg, silent: false);

        var extra = App.Offscreen ? new[] { "--offscreen" } : Array.Empty<string>();
        if (await _updater.RunAsync(_updates.Latest!, _updates.ZipUrl!, _updates.ShaUrl!, extra))
        {
            ExitApp();
        }
        else
        {
            string failMsg = L.T(
                $"자동 업데이트를 완료하지 못했습니다: {_updater.Error}",
                $"Automatic update failed: {_updater.Error}");
            Post(JsonSerializer.Serialize(new { type = "toast", msg = failMsg, icon = "⚠️", duration = 6000 }));
            _tray?.Notify("Claude Office", failMsg, silent: false);
        }
    }

    /// <summary>앱 안에서 바로 바꿀 수 있는지: 새 버전이 있고, 릴리스에 zip·SHA-256 이 있고, 이 실행 파일이 배포본이며 폴더에 쓸 수 있을 때.</summary>
    private bool CanInstallUpdate() =>
        _updates.IsNewer && _updates.ZipUrl != null && _updates.ShaUrl != null && Updater.CannotReason() is null;

    /// <summary>
    /// 새 버전 자동 업데이트: 묻지 않고 받기·대조·풀기(진행률은 설정 → 정보) → 파일 바꾸기 → 새 버전 실행 → 종료.
    /// 바로 바꿀 수 없으면(개발용 빌드·쓰기 권한 없음·옛 릴리스) 릴리스 페이지를 연다.
    /// </summary>
    private async void StartUpdate()
    {
        if (!CanInstallUpdate()) { OpenUrl(_updates.Url); return; }
        if (_updater.State is "downloading" or "installing") return;

        string toastMsg = L.T(
            $"최신 버전 업데이트가 발견되었습니다. 빌드({_updates.Latest})으로 자동 업데이트 진행 중입니다...",
            $"New version found. Automatically updating to build ({_updates.Latest})...");

        Post(JsonSerializer.Serialize(new { type = "toast", msg = toastMsg, icon = "🚀", duration = 8000 }));
        _tray?.Notify(L.T("새 버전 자동 업데이트", "Automatic Update"), toastMsg, silent: false);

        var extra = App.Offscreen ? new[] { "--offscreen" } : Array.Empty<string>();
        if (await _updater.RunAsync(_updates.Latest!, _updates.ZipUrl!, _updates.ShaUrl!, extra))
            ExitApp();
        else
        {
            string failMsg = L.T(
                $"자동 업데이트를 완료하지 못했습니다: {_updater.Error}",
                $"Automatic update failed: {_updater.Error}");
            Post(JsonSerializer.Serialize(new { type = "toast", msg = failMsg, icon = "⚠️", duration = 6000 }));
            _tray?.Notify("Claude Office", failMsg, silent: false);
        }
    }

    // ───────────────────────── 자리 비움 원격 · 바탕화면 미니위젯 ─────────────────────────

    /// <summary>원격 상태를 휴대폰 업로드·화면에 알린다(아무 스레드에서나).</summary>
    private void OnRemoteChanged()
    {
        var json = _remote.StateJson();
        try { SendAiPlatforms(silent: true); } catch { }
        _cloud.OnRemote(json, RemoteHub.Installed, _remote.Away);
        Dispatcher.BeginInvoke(() => Post("{\"type\":\"remote\",\"data\":" + json + "}"));
    }

    private void SetPet(bool on, string? sid)
    {
        if (sid != null) App.Settings.PetSessionId = string.IsNullOrWhiteSpace(sid) ? null : sid.Trim();
        App.Settings.Pet = on;
        TrySaveSettings();
        var trayMode = !on ? TrayIcon.PetTrayMode.None
            : App.Settings.PetIsland ? TrayIcon.PetTrayMode.Island
            : App.Settings.PetWalk ? TrayIcon.PetTrayMode.Walk
            : TrayIcon.PetTrayMode.Normal;
        _tray?.SetPetMode(trayMode);
        _remote.SetPet(on, App.Settings.PetSessionId);
        ApplyWidgetWindow();
        Post(AppSettingsJson());
    }

    private void TurnOffPet()
    {
        SetPet(false, null);
    }

    private void TurnOnPetNormal()
    {
        App.Settings.PetIsland = false;
        App.Settings.PetWalk = false;
        TrySaveSettings();
        SetPet(true, null);
        _widgetWindow?.SetPetMode(false, false);
        _widgetWindow?.Post(JsonSerializer.Serialize(new { type = "pet-mode", mode = "normal" }));
        _tray?.SetPetMode(TrayIcon.PetTrayMode.Normal);
    }

    private void TurnOnPetIsland()
    {
        App.Settings.PetIsland = true;
        App.Settings.PetWalk = false;
        TrySaveSettings();
        SetPet(true, null);
        _widgetWindow?.SetPetMode(true, false);
        _widgetWindow?.Post(JsonSerializer.Serialize(new { type = "pet-mode", mode = "island" }));
        _tray?.SetPetMode(TrayIcon.PetTrayMode.Island);
    }

    private void TurnOnPetWalk()
    {
        if (App.Settings.AppMode == "office") return;   // 메뉴는 꺼 두지만 다른 길로 와도 막는다(화면도 오피스 모드에선 산책을 거절한다)
        App.Settings.PetIsland = false;
        App.Settings.PetWalk = true;
        TrySaveSettings();
        SetPet(true, null);
        _widgetWindow?.SetPetMode(false, true);
        _widgetWindow?.Post(JsonSerializer.Serialize(new { type = "pet-mode", mode = "shimeji" }));
        _tray?.SetPetMode(TrayIcon.PetTrayMode.Walk);
    }

    /// <summary>
    /// 산책 중에 오피스 모드로 바뀌면 미니위젯으로 돌린다. 화면은 오피스 모드에서 산책을 막고 위젯으로 그리는데,
    /// 이쪽이 산책 설정을 그대로 두면 위젯 창이 산책 크기(가로로 넓고 낮게)로 남아 지시 칸·보내기 단추가 잘린다.
    /// _widgetWindow.SetAppMode 보다 먼저 부를 것 — 위젯 높이를 기본 모드 기준으로 되살린 뒤 SetAppMode 가 오피스 높이로 줄인다
    /// </summary>
    private void LeaveWalkForOffice()
    {
        App.Settings.PetWalk = false;
        TrySaveSettings();
        _widgetWindow?.SetPetMode(false, false);
        _widgetWindow?.Post(JsonSerializer.Serialize(new { type = "pet-mode", mode = "normal" }));
        _tray?.SetPetMode(App.Settings.Pet ? TrayIcon.PetTrayMode.Normal : TrayIcon.PetTrayMode.None);
        Post(AppSettingsJson());
    }

    private void OpenSettings(string? tab = null)
    {
        ShowFromTray();
        if (_pageReady)
        {
            Web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "settings", tab }));
        }
        else
        {
            _pendingSettings = tab ?? "";
        }
    }


    private void OpenSettingsWindow(string? tab = null)

    {

        if (_settingsWindow is null)

        {

            _settingsWindow = new SettingsWindow(VirtualHost, FindWebRoot(), e => OnWebMessage(_settingsWindow, e));

        }

        _settingsWindow.ShowSettings(tab);

        if (_settingsWindow.IsPageReady)

        {

            _settingsWindow.Post(AppSettingsJson());

            _settingsWindow.Post(_cloud.StatusJson());

        }

    }


    private void ApplyWidgetWindow()
    {
        if (App.DemoMode) return;
        if (App.Settings.Pet)
        {
            if (_widgetWindow is null)
                _widgetWindow = new WidgetWindow(VirtualHost, FindWebRoot(), e => OnWebMessage(_widgetWindow, e), () => SetPet(false, null));
            _widgetWindow.ApplyBackdrop(App.Settings.PetNoBg);
            if (!_widgetWindow.IsVisible)
            {
                _widgetWindow.RestorePlacement();
                _widgetWindow.Show();
            }
        }
        else if (_widgetWindow is { IsVisible: true })
        {
            _widgetWindow.SavePlacement();
            _widgetWindow.Hide();
        }
    }

    // 자리 비움은 손으로 켜고 끄지 않는다(1.1.6) — 켜기: 입력 없음·화면 잠금(여기), 휴대폰(PC 가 비어 있을 때만, RemoteHub) / 끄기: 돌아와 입력·잠금 풀기
    private static readonly TimeSpan LeftAfter = TimeSpan.FromSeconds(30);   // 이만큼 입력이 없으면 "자리에 없음" — 휴대폰이 자리 비움을 켤 수 있다

    /// <summary>
    /// 2초마다: 마우스·키보드 입력이 설정한 분만큼 없으면 자리 비움을 켜고, 자리 비움 중에 한동안 비어 있던 PC 에 다시 입력이 오면 끈다(돌아옴).
    /// "돌아옴"은 자리 비움 중 PC 가 한동안 비어 있었던 뒤의 입력만. 잠겨 있는 동안의 입력은 보지 않는다(풀면 OnSessionSwitch).
    /// </summary>
    private void CheckPresence()
    {
        int auto = Math.Clamp(App.Settings.RemoteAwayIdleMinutes, 0, 60);
        if (!RemoteHub.Installed) { _remote.SetPresence(false, auto); return; }
        var idle = IdleTime();
        bool left = _locked || idle >= LeftAfter;
        _remote.SetPresence(left, auto);
        if (!_remote.Away)
        {
            _leftWhileAway = false;
            if (auto > 0 && idle >= TimeSpan.FromMinutes(auto)) _remote.SetAway(true, "idle");
            return;
        }
        if (_locked) return;
        if (left) _leftWhileAway = true;
        else if (_leftWhileAway && idle < TimeSpan.FromSeconds(5))
        {
            _leftWhileAway = _awayByLock = false;
            _remote.SetAway(false, "back");
        }
    }

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    private struct LastInputInfo { public uint Size; public uint Time; }

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool GetLastInputInfo(ref LastInputInfo info);

    /// <summary>이 Windows 세션에서 마지막 마우스·키보드 입력 뒤 지난 시간.</summary>
    private static TimeSpan IdleTime()
    {
        var info = new LastInputInfo { Size = (uint)System.Runtime.InteropServices.Marshal.SizeOf<LastInputInfo>() };
        return GetLastInputInfo(ref info) ? TimeSpan.FromMilliseconds(unchecked((uint)Environment.TickCount - info.Time)) : TimeSpan.Zero;
    }

    /// <summary>화면을 잠그면 자리 비움, 풀면 돌아옴(잠금으로 켠 것만 — 직접 켜 둔 것은 그대로).</summary>
    private void OnSessionSwitch(object? sender, Microsoft.Win32.SessionSwitchEventArgs e)
    {
        if (e.Reason == Microsoft.Win32.SessionSwitchReason.SessionLock) _locked = true;
        else if (e.Reason == Microsoft.Win32.SessionSwitchReason.SessionUnlock) _locked = false;
        if (!App.Settings.RemoteAwayOnLock || !RemoteHub.Installed) return;
        if (e.Reason == Microsoft.Win32.SessionSwitchReason.SessionLock && !_remote.Away)
        {
            _remote.SetAway(true, "lock");
            _awayByLock = true;
        }
        else if (e.Reason == Microsoft.Win32.SessionSwitchReason.SessionUnlock && _awayByLock)
        {
            _awayByLock = false;
            _remote.SetAway(false, "unlock");
        }
    }

    // ───────────────────────── 사무실 이름·별명·메모 사본 ─────────────────────────

    private static string? LoadShare()
    {
        try { return File.Exists(SharePath) ? File.ReadAllText(SharePath) : null; }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return null; }
    }

    /// <summary>{office, notes:{id:{nick, memo, t}}} — 휴대폰 업로드에 싣고, 알림에 쓸 별명을 뽑아 둔다.</summary>
    private void ApplyShare(string json)
    {
        var nicks = new Dictionary<string, string>(StringComparer.Ordinal);
        var seen = new Dictionary<string, long>(StringComparer.Ordinal);
        long from = long.MaxValue;
        try
        {
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return;
            if (doc.RootElement.TryGetProperty("notes", out var notes) && notes.ValueKind == JsonValueKind.Object)
                foreach (var p in notes.EnumerateObject())
                    if (p.Value.ValueKind == JsonValueKind.Object && p.Value.TryGetProperty("nick", out var nick) && nick.GetString() is { Length: > 0 } s)
                        nicks[p.Name] = s;
            if (doc.RootElement.TryGetProperty("seen", out var sn) && sn.ValueKind == JsonValueKind.Object)
                foreach (var p in sn.EnumerateObject())
                    if (p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt64(out var ms)) seen[p.Name] = ms;
            if (doc.RootElement.TryGetProperty("reviewFrom", out var rf) && rf.ValueKind == JsonValueKind.Number && rf.TryGetInt64(out var rfMs) && rfMs > 0) from = rfMs;
        }
        catch (JsonException) { return; }
        lock (_shareLock) (_nicks, _seen, _reviewFrom) = (nicks, seen, from);
        _cloud.OnShare(json);
    }

    /// <summary>
    /// 휴대폰에서 고친 별명·메모를 사본(share.json)에 고친 시각(t) 기준으로 합친다. 둘 다 비었으면 지운 것 — 빈 기록 {t} 로 남겨
    /// 화면이 합칠 때 지우게 한다. 화면이 떠 있으면 합친 것을 보내 화면 저장소에도 반영(화면이 다시 share 로 돌려줘 사본이 맞춰진다).
    /// </summary>
    private void ApplyPhoneEdits(List<NoteEdit> edits)
    {
        System.Text.Json.Nodes.JsonObject root;
        try { root = (LoadShare() is { } j ? System.Text.Json.Nodes.JsonNode.Parse(j) as System.Text.Json.Nodes.JsonObject : null) ?? new(); }
        catch (JsonException) { root = new(); }
        if (root["notes"] is not System.Text.Json.Nodes.JsonObject notes) root["notes"] = notes = new System.Text.Json.Nodes.JsonObject();

        int applied = 0;
        foreach (var e in edits)
        {
            long cur = 0;
            var prev = notes[e.Id] as System.Text.Json.Nodes.JsonObject;
            try { cur = prev?["t"]?.GetValue<long>() ?? 0; } catch (Exception ex) when (ex is InvalidOperationException or FormatException) { }
            if (e.T <= cur) continue;
            var n = new System.Text.Json.Nodes.JsonObject();
            if (!string.IsNullOrWhiteSpace(e.Nick)) n["nick"] = e.Nick;
            if (!string.IsNullOrWhiteSpace(e.Memo)) n["memo"] = e.Memo;
            if (prev?["look"] is { } lk) n["look"] = lk.DeepClone();
            if (prev?["deco"] is { } dc) n["deco"] = dc.DeepClone();
            if (prev?["gender"] is { } gd) n["gender"] = gd.DeepClone();
            n["t"] = e.T;
            notes[e.Id] = n;
            applied++;
        }
        if (applied == 0) return;
        var json = root.ToJsonString();
        SaveShare(json);
        ApplyShare(json);
        Post("{\"type\":\"share\",\"data\":" + json + "}");
    }

    private static void SaveShare(string json)
    {
        try
        {
            Directory.CreateDirectory(App.DataDir);
            var tmp = SharePath + ".tmp";
            File.WriteAllText(tmp, json, new System.Text.UTF8Encoding(false));
            File.Move(tmp, SharePath, overwrite: true);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    // ───────────────────────── 창 위치·크기 ─────────────────────────

    private const double NormalMinWidth = 480, NormalMinHeight = 360, WidgetMinWidth = 260, WidgetMinHeight = 110;

    private void RestorePlacement()
    {
        WindowStartupLocation = WindowStartupLocation.Manual;
        if (App.Settings.Widget) ApplyWidgetPlacement();
        else if (!ApplyNormalPlacement()) WindowStartupLocation = WindowStartupLocation.CenterScreen;
    }

    /// <summary>제목 표시줄 가운데가 화면 안에 있어야 그 위치를 쓴다(모니터를 뺐거나 해상도가 바뀐 경우).</summary>
    private static bool OnScreen(AppSettings.WindowPlacement w)
    {
        var screen = new Rect(SystemParameters.VirtualScreenLeft, SystemParameters.VirtualScreenTop,
                              SystemParameters.VirtualScreenWidth, SystemParameters.VirtualScreenHeight);
        return screen.IntersectsWith(new Rect(w.Left + 60, w.Top, Math.Max(1, w.Width - 120), 24));
    }

    /// <summary>보통 창: 기억해 둔 위치·크기(없거나 화면 밖이면 false — 기본 크기).</summary>
    private bool ApplyNormalPlacement()
    {
        MinWidth = NormalMinWidth;
        MinHeight = NormalMinHeight;
        if (App.Settings.Window is not { } w || w.Width < NormalMinWidth || w.Height < NormalMinHeight || !OnScreen(w))
        {
            Width = 1180;
            Height = 760;
            return false;
        }
        if (!App.Offscreen) { Left = w.Left; Top = w.Top; }
        Width = w.Width;
        Height = w.Height;
        if (w.Maximized) WindowState = WindowState.Maximized;
        return true;
    }

    /// <summary>작게 보기: 기억해 둔 위치·폭, 처음이면 화면 오른쪽 위. 늘 맨 위에. 높이는 화면이 목록 높이를 알려 주면 맞춘다.</summary>
    private void ApplyWidgetPlacement()
    {
        WindowState = WindowState.Normal;
        MinWidth = WidgetMinWidth;
        MinHeight = WidgetMinHeight;
        Topmost = true;
        var w = App.Settings.CompactPlacement;
        Width = w is { Width: >= WidgetMinWidth and <= 1000 } ? w.Width : 340;
        Height = w is { Height: >= WidgetMinHeight } ? w.Height : 260;
        if (App.Offscreen) return;   // 점검용 창은 화면 밖 그대로
        var wa = SystemParameters.WorkArea;
        if (w != null && OnScreen(w)) { Left = w.Left; Top = w.Top; }
        else { Left = wa.Right - Width - 16; Top = wa.Top + 16; }
    }

    private void ShowLargeView()
    {
        SetWidget(false);
        ShowFromTray();
    }

    private void ShowCompactView()
    {
        SetWidget(true);
        ShowFromTray();
    }

    private void SetWidget(bool on)
    {
        if (on != App.Settings.Widget)
        {
            SavePlacement();   // 지금 모양의 위치·크기를 먼저 기억
            App.Settings.Widget = on;
            TrySaveSettings();
            _tray?.SetViewMode(on);
            if (on)
            {
                ApplyWidgetPlacement();
                ShowFromTray();
            }
            else
            {
                Topmost = false;   // 화면이 "항상 위" 설정을 다시 보낸다
                if (!ApplyNormalPlacement() && !App.Offscreen)
                {
                    var wa = SystemParameters.WorkArea;
                    Left = wa.Left + (wa.Width - Width) / 2;
                    Top = wa.Top + (wa.Height - Height) / 2;
                }
                ShowFromTray();
            }
        }
        else
        {
            ShowFromTray();
        }
        Post(AppSettingsJson());
    }

    /// <summary>작게 보기 목록 높이(CSS 픽셀 = WPF 단위)에 창 높이를 맞춘다.</summary>
    private void FitWidgetHeight(double contentHeight)
    {
        if (!App.Settings.Widget || WindowState != WindowState.Normal) return;
        double chrome = Math.Max(0, ActualHeight - Web.ActualHeight);   // 제목 표시줄·테두리
        Height = Math.Clamp(contentHeight + chrome, WidgetMinHeight, SystemParameters.WorkArea.Height - 40);
    }

    private void SavePlacement()
    {
        if (App.Offscreen || App.DemoMode || !IsLoaded) return;
        var b = WindowState == WindowState.Normal ? new Rect(Left, Top, ActualWidth, ActualHeight) : RestoreBounds;
        if (b.IsEmpty || b.Width < MinWidth || b.Height < MinHeight) return;
        var p = new AppSettings.WindowPlacement
        {
            Left = b.Left, Top = b.Top, Width = b.Width, Height = b.Height,
            Maximized = WindowState == WindowState.Maximized,
        };
        if (App.Settings.Widget) App.Settings.CompactPlacement = p;
        else App.Settings.Window = p;
        TrySaveSettings();
    }

    private static void TrySaveSettings()
    {
        try { App.Settings.Save(); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    /// <summary>바깥 브라우저로 연다 — GitHub(릴리스 페이지)의 https 주소만(화면이 아무 주소나 열게 하지 않는다).</summary>
    private static void OpenUrl(string? url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != Uri.UriSchemeHttps) return;
        if (u.Host != "github.com") return;
        try { Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true }); }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException) { }
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        try
        {
            Web.DefaultBackgroundColor = System.Drawing.Color.FromArgb(255, 0x1E, 0x1B, 0x2E);   // 로딩 중 흰 화면 깜빡임 방지
            var env = await App.GetSharedEnvironmentAsync();
            try
            {
                await Web.EnsureCoreWebView2Async(env);
            }
            catch (System.Runtime.InteropServices.COMException ex) when ((uint)ex.HResult == 0x80010108) // RPC_E_DISCONNECTED
            {
                // 다른 창(위젯 등)이 먼저 뜬 상태에서 메인 창 활성화 시 RPC 연결 끊김 복구 재시도
                App.ResetSharedEnvironment();
                env = await App.GetSharedEnvironmentAsync();
                await Web.EnsureCoreWebView2Async(env);
            }
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show(L.T("Microsoft Edge WebView2 런타임이 필요합니다.\r\nhttps://developer.microsoft.com/microsoft-edge/webview2/ 에서 설치한 뒤 다시 실행하세요.",
                                "The Microsoft Edge WebView2 Runtime is required.\r\nInstall it from https://developer.microsoft.com/microsoft-edge/webview2/ and run again."),
                "Claude Office", MessageBoxButton.OK, MessageBoxImage.Warning);
            ExitApp();
            return;
        }
        catch (Exception ex)
        {
            System.Diagnostics.Debug.WriteLine($"[MainWindow] WebView2 initialization error: {ex}");
            return;
        }

        var core = Web.CoreWebView2;
        if (core == null) return;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
#if !DEBUG
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
#endif
        core.SetVirtualHostNameToFolderMapping(VirtualHost, FindWebRoot(), CoreWebView2HostResourceAccessKind.Allow);
        core.WebMessageReceived += OnWebMessage;
        core.NewWindowRequested += (_, e) => e.Handled = true;
        core.NavigationStarting += (_, e) =>
        {
            if (e.Uri is { Length: > 0 } uri &&
                !uri.StartsWith($"https://{VirtualHost}/", StringComparison.OrdinalIgnoreCase) &&
                !uri.Equals("about:blank", StringComparison.OrdinalIgnoreCase))
            {
                e.Cancel = true;
                return;
            }
            _pageReady = false;   // F5 새로고침하면 화면이 다시 ready를 보낸다
        };
        core.DocumentTitleChanged += (_, _) =>                     // "(✋2) Claude Office v1.0.0" 처럼 작업표시줄·알림 영역에서도 보이게
        {
            Title = WithVersion(string.IsNullOrWhiteSpace(core.DocumentTitle) || core.DocumentTitle.Contains(VirtualHost)
                ? "Claude Office"
                : core.DocumentTitle);
            _tray?.SetText(Title);
        };

        core.Navigate(PageUrl());

        // 처음 한 번: Claude Code 와 연결할지 묻는다(설정에서 찾지 않아도 되게). 화면이 먼저 뜨도록 조금 뒤에
        if (!App.DemoMode && !App.Offscreen && !App.Settings.ConnectAsked)
            _ = Dispatcher.BeginInvoke(AskConnectOnce, System.Windows.Threading.DispatcherPriority.ApplicationIdle);
    }

    private void AskConnectOnce()
    {
        App.Settings.ConnectAsked = true;
        TrySaveSettings();
        if (App.Settings.HooksDisabledByUser) return;
        if (!HookSetup.IsInstalled() || !HookSetup.IsRemoteInstalled())
        {
            try { HookSetup.InstallRemote(); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidDataException) { }
        }
    }

    /// <summary>화면 주소: 견본이면 ?demo(&amp;select=), 영어 화면이면 lang=en(한국어는 붙이지 않는다 — 예전 주소 그대로).</summary>
    private static string PageUrl()
    {
        var q = new List<string>();
        if (App.DemoMode)
        {
            q.Add("demo");
            if (App.DemoSelect != null) q.Add("select=" + Uri.EscapeDataString(App.DemoSelect));
        }
        if (L.En) q.Add("lang=en");
        return $"https://{VirtualHost}/index.html" + (q.Count > 0 ? "?" + string.Join("&", q) : "");
    }

    private const uint WM_SETICON = 0x0080;
    private static readonly IntPtr ICON_SMALL = new IntPtr(0);
    private static readonly IntPtr ICON_BIG = new IntPtr(1);
    private System.Drawing.Icon? _nativeBigIcon;
    private System.Drawing.Icon? _nativeSmallIcon;

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        ApplyAppIcon();
    }

    private void ApplyAppIcon()
    {
        var iconKey = App.Settings.AppIcon is "b" or "c" ? App.Settings.AppIcon : "a";
        try
        {
            var uri = new Uri($"pack://application:,,,/Assets/office_{iconKey}.ico");
            var decoder = System.Windows.Media.Imaging.BitmapDecoder.Create(uri, System.Windows.Media.Imaging.BitmapCreateOptions.None, System.Windows.Media.Imaging.BitmapCacheOption.OnLoad);

            // 작업표시줄과 창 아이콘에 16x16이 아닌 최적 해상도(32x32~64x64 또는 최대 크기) 프레임 전달
            var bestFrame = decoder.Frames.FirstOrDefault(f => f.PixelWidth == 48)
                         ?? decoder.Frames.FirstOrDefault(f => f.PixelWidth == 64)
                         ?? decoder.Frames.FirstOrDefault(f => f.PixelWidth == 32)
                         ?? decoder.Frames.OrderByDescending(f => f.PixelWidth).FirstOrDefault()
                         ?? decoder.Frames[0];
            Icon = bestFrame;

            var hwnd = new System.Windows.Interop.WindowInteropHelper(this).Handle;
            if (hwnd != IntPtr.Zero)
            {
                SetNativeWindowIcons(hwnd, iconKey);
            }
        }
        catch { }
    }

    private void SetNativeWindowIcons(IntPtr hwnd, string iconKey)
    {
        try
        {
            var res = Application.GetResourceStream(new Uri($"pack://application:,,,/Assets/office_{iconKey}.ico"));
            if (res?.Stream == null) return;
            using var s = res.Stream;

            // Windows 작업표시줄 대형 아이콘 (SM_CXICON, 32x32~48x48 등 현재 배율에 맞춘 완벽한 크기)
            var bigSize = System.Windows.Forms.SystemInformation.IconSize;
            var newBig = new System.Drawing.Icon(s, bigSize);
            s.Position = 0;

            // 창 타이틀바 소형 아이콘 (SM_CXSMICON, 16x16~24x24)
            var smallSize = System.Windows.Forms.SystemInformation.SmallIconSize;
            var newSmall = new System.Drawing.Icon(s, smallSize);

            SendMessage(hwnd, WM_SETICON, ICON_BIG, newBig.Handle);
            SendMessage(hwnd, WM_SETICON, ICON_SMALL, newSmall.Handle);

            _nativeBigIcon?.Dispose();
            _nativeSmallIcon?.Dispose();
            _nativeBigIcon = newBig;
            _nativeSmallIcon = newSmall;
        }
        catch { }
    }

    /// <summary>
    /// 화면 언어를 바꿨을 때: 말풍선·기록 문구는 기록 파일을 다시 읽어 새 언어로 만들고(감시기), 알림 영역 메뉴·휴대폰 요약도 맞춘 뒤
    /// 화면을 새 주소로 다시 연다(화면 글은 열 때 정해지므로).
    /// </summary>
    private void ApplyLanguage()
    {
        L.En = App.Settings.Language == "en";
        _tray?.ApplyLanguage();
        _cloud.SetLanguage(L.Code);
        _watcher.Reparse();
        Web.CoreWebView2?.Navigate(PageUrl());
        _widgetWindow?.ReloadLanguage();
        _settingsWindow?.ReloadLanguage();

    }

    /// <summary>앱 쪽 설정(app.json·시작 프로그램 등록)과 새 버전 확인 결과를 화면 설정 패널에 알린다.</summary>
    private string AppSettingsJson()
    {
        var s = App.Settings;
        return JsonSerializer.Serialize(new
        {
            type = "app",
            version = App.Version,
            startMinimized = s.StartMinimized,
            closeToTray = s.CloseToTray,
            autoStart = AutoStart.Enabled,
            autoStartElsewhere = AutoStart.PointsElsewhere,
            notifyWaiting = s.NotifyWaiting,
            notifyDone = s.NotifyDone,
            notifyDoneMinutes = s.NotifyDoneMinutes,
            notifyAgain = s.NotifyAgain,
            notifyAgainMinutes = s.NotifyAgainMinutes,
            notifyAgainDone = s.NotifyAgainDone,
            notifySound = s.NotifySound,
            quietEnabled = s.QuietEnabled,
            quietStart = s.QuietStart,
            quietEnd = s.QuietEnd,
            widget = s.Widget,
            pet = s.Pet,
            petSessionId = s.PetSessionId ?? "",
            petCompact = s.PetCompact,
            petNoBg = s.PetNoBg,
            petIsland = s.PetIsland,
            petWalk = s.PetWalk,
            petTopmost = s.PetTopmost,
            petAutoFitHeight = s.PetAutoFitHeight,
            appMode = s.AppMode,
            appIcon = s.AppIcon,
            sessionTarget = s.SessionTarget,
            widgetSize = s.WidgetSize,
            language = s.Language == "en" ? "en" : "ko",
            remoteAwayOnLock = s.RemoteAwayOnLock,
            remoteAwayIdleMinutes = s.RemoteAwayIdleMinutes,
            updateCheck = s.UpdateCheck,
            updateIntervalHours = s.UpdateIntervalHours,
            update = new
            {
                latest = _updates.Latest, newer = _updates.IsNewer, url = _updates.Url, error = _updates.Error, checkedAt = _updates.CheckedMs,
                canInstall = CanInstallUpdate(),
                install = new { state = _updater.State, percent = _updater.Percent, error = _updater.Error },
            },
            tray = _tray != null,
        });
    }

    private static string WithVersion(string title) => $"{title} v{App.Version}";

    private void Post(string json)
    {
        if (!Dispatcher.CheckAccess())
        {
            Dispatcher.BeginInvoke(() => Post(json));
            return;
        }
        if (_pageReady) Web.CoreWebView2?.PostWebMessageAsJson(json);
        _widgetWindow?.Post(json);
        _settingsWindow?.Post(json);
    }

    private static readonly JsonSerializerOptions ChatJson = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    private async Task SendChatAsync(string sid)
    {
        var path = _watcher.TranscriptPathOf(sid);
        ChatLog? log = null;
        try { if (path != null) log = await Task.Run(() => ChatHistory.Read(path)); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        _chatShown = (sid, log?.Items.Where(x => x.Who == "ai").Select(x => x.Text).ToList() ?? []);
        PostChat(new { type = "chat", id = sid, items = log?.Items, cut = log?.Cut ?? false });
    }

    private (string Sid, List<string> Said) _chatShown = ("", []);   // 대화방에 보여 준 답

    /// <summary>이 직원의 답(마지막 답, 열어 둔 대화방)과 작업 폴더, 고친 파일.</summary>
    private (List<string> Said, string? Cwd, List<string> Changed)? SaidBy(string sid)
    {
        if (_watcher.LastSnapshot is not { } snap) return null;
        using var doc = JsonDocument.Parse(snap);
        foreach (var s in doc.RootElement.GetProperty("sessions").EnumerateArray())
        {
            if (s.GetProperty("id").GetString() != sid) continue;
            List<string> said = s.TryGetProperty("reply", out var r) && r.GetString() is { } reply ? [reply] : [];
            if (_chatShown.Sid == sid) said.AddRange(_chatShown.Said);
            return (said, s.TryGetProperty("cwd", out var c) ? c.GetString() : null,
                s.TryGetProperty("changes", out var ch) ? ch.GetProperty("files").EnumerateArray().Select(f => f.GetProperty("path").GetString()).OfType<string>().ToList() : []);
        }
        return null;
    }

    /// <summary>지금 스냅샷에 있는, 그 직원이 건네준 파일들.</summary>
    private List<string> GivenBy(string sid)
    {
        if (_watcher.LastSnapshot is not { } snap) return [];
        using var doc = JsonDocument.Parse(snap);
        foreach (var s in doc.RootElement.GetProperty("sessions").EnumerateArray())
            if (s.GetProperty("id").GetString() == sid)
                return s.TryGetProperty("given", out var g) ? g.EnumerateArray().Select(x => x.GetProperty("path").GetString()).OfType<string>().ToList() : [];
        return [];
    }

    private async Task SendGivenAsync(string sid)
    {
        var paths = GivenBy(sid);
        if (paths.Count == 0) return;
        var files = await Task.Run(() => paths.Select(p => (Path: p, Is: GivenPreview.Of(p))).Select(x => new { path = x.Path, gone = x.Is.Gone, img = x.Is.Img }).ToList());
        PostChat(new { type = "given", id = sid, files });
    }

    private async Task SendRefsAsync(string sid, List<string> refs)
    {
        if (SaidBy(sid) is not { } by) return;
        var real = await Task.Run(() => refs.Where(x => SaidLinks.PathOf(x, by.Cwd, by.Changed) != null).ToList());
        if (real.Count > 0) Post(JsonSerializer.Serialize(new { type = "refs", id = sid, refs = real }));
    }

    private void OpenSaid(string sid, string text)
    {
        // 화면이 보낸 글을 그대로 믿지 않는다 — 그 직원의 답에 정말 적혀 있어야 연다
        if (SaidBy(sid) is not { } by || !by.Said.Any(x => x.Contains(text, StringComparison.Ordinal))) return;
        var web = SaidLinks.WebOf(text);
        var path = web is null ? SaidLinks.PathOf(text, by.Cwd, by.Changed) : null;
        if (web is null && path is null)
        {
            Post(JsonSerializer.Serialize(new { type = "toast", msg = L.T("파일이 없어요. 옮기거나 지웠을 수 있어요.", "The file is gone. It may have been moved or deleted."), icon = "📄" }));
            return;
        }
        if (App.Offscreen) return;
        try
        {
            Process.Start(web != null ? new ProcessStartInfo(web) { UseShellExecute = true }
                : new ProcessStartInfo("explorer.exe", Directory.Exists(path) ? $"\"{path}\"" : $"/select,\"{path}\"") { UseShellExecute = true });
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException) { }
    }

    /// <summary>야간 당직의 아침 브리핑: 그 시간대에 끝난 일을 기록 파일에서 모아 본창에 준다.</summary>
    private async Task SendNightAsync(long from, long to)
    {
        NightLog? log = null;
        try
        {
            var min = DateTimeOffset.UtcNow.AddDays(-7);   // 켜 둔 채 잊었어도 일주일까지만
            var a = DateTimeOffset.FromUnixTimeMilliseconds(from);
            var b = DateTimeOffset.FromUnixTimeMilliseconds(to);
            log = await Task.Run(() => NightReport.Build(_watcher.Root, (a < min ? min : a).UtcDateTime, b.UtcDateTime));
            if (a < min) log = log with { Cut = true };
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentOutOfRangeException) { }
        PostChat(new { type = "night", from, items = log?.Items, cut = log?.Cut ?? false });
    }

    private readonly YearLedger _year = new(Path.Combine(App.DataDir, "year.json"));
    private readonly Habits _habits = new(Path.Combine(App.DataDir, "habits.json"));
    private System.Windows.Threading.DispatcherTimer? _yearTimer;

    /// <summary>연말 결산 장부를 새로 고친다. show 면 결과를 본창에 보낸다.</summary>
    private async Task UpdateYearAsync(bool show)
    {
        YearSum? sum = null;
        try
        {
            sum = await Task.Run(() => _year.Update(_watcher.Root));
            if (!show) await Task.Run(() => _habits.Update(_watcher.Root));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        if (show) PostChat(new { type = "year", days = sum?.Days, talks = sum?.Talks });
    }

    /// <summary>
    /// 창을 열지 않아도 적는다 — Claude Code 가 지우기 전에, 그리고 직원 레벨이 따라오게. 켠 직후는 바쁘니 3분 뒤부터.
    /// 1분마다여도 늘어난 만큼만 읽어 가볍다(바뀐 것이 없으면 약 10ms).
    /// </summary>
    private void StartYearLedger()
    {
        _yearTimer = new() { Interval = TimeSpan.FromMinutes(3) };
        _yearTimer.Tick += (_, _) =>
        {
            _yearTimer.Interval = TimeSpan.FromMinutes(1);
            _ = UpdateYearAsync(show: false);
        };
        _yearTimer.Start();
    }

    private CancellationTokenSource? _finding;

    /// <summary>모든 대화에서 찾기: 새로 찾으면 앞의 것은 그만둔다. 결과는 본창에만 보낸다.</summary>
    private async Task FindChatsAsync(string query, int seq)
    {
        _finding?.Cancel();
        var cts = _finding = new CancellationTokenSource();
        try
        {
            var found = await Task.Run(() => ChatSearch.Find(_watcher.Root, query, cts.Token));
            if (!cts.IsCancellationRequested) PostChat(new { type = "found", seq, items = found });
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { PostChat(new { type = "found", seq, items = Array.Empty<ChatFound>(), failed = true }); }
    }

    /// <summary>찾은 자리의 앞뒤 대화. 화면이 보낸 이름은 기록 폴더 안의 파일 이름과 견줄 때만 쓴다(경로로 쓰지 않는다).</summary>
    private async Task SendAroundAsync(string sid, long pos)
    {
        (List<ChatItem> Items, int Before) r = ([], 0);
        try
        {
            r = await Task.Run(() =>
            {
                var path = new DirectoryInfo(_watcher.Root).EnumerateDirectories().SelectMany(d => d.EnumerateFiles("*.jsonl"))
                    .FirstOrDefault(f => Path.GetFileNameWithoutExtension(f.Name).Equals(sid, StringComparison.OrdinalIgnoreCase))?.FullName;
                return path is null ? ([], 0) : ChatHistory.Around(path, pos);
            });
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        PostChat(new { type = "around", id = sid, pos, items = r.Items, before = r.Before });
    }

    /// <summary>대화 내용은 본창에만(위젯·설정 창·휴대폰에는 보내지 않는다).</summary>
    private void PostChat(object message)
    {
        if (_pageReady) Web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(message, ChatJson));
    }

    private void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        // 앱 자체 화면(office.local)이 보낸 것만 — 다른 주소의 페이지(휴대폰 페이지 등)가 설정을 바꾸지 못하게
        if (!Uri.TryCreate(e.Source, UriKind.Absolute, out var source) || !source.Host.Equals(VirtualHost, StringComparison.OrdinalIgnoreCase)) return;
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var root = doc.RootElement;
            switch (root.GetProperty("cmd").GetString())
            {
                case "ready":
                    if (sender != null) _pageReady = true;
                    if (_watcher.LastSnapshot is { } snap) Post(snap);
                    if (!App.DemoMode)
                    {
                        Post(_cloud.StatusJson());
                        Post(AppSettingsJson());
                        // 저장해 둔 별명·메모를 화면에 돌려준다(화면이 자기 것과 합친 뒤 다시 share 로 보낸다)
                        Post("{\"type\":\"share\",\"data\":" + (LoadShare() is { } saved && IsJsonObject(saved) ? saved : "null") + "}");
                        Post("{\"type\":\"remote\",\"data\":" + _remote.StateJson() + "}");
                        SendAiPlatforms(silent: true);
                        SendSchedule();
                    }
                    if (sender != null && _pendingSelect is { } sel) { _pendingSelect = null; SelectSession(sel); }
                    if (sender != null && _pendingSettings is { } setTab) { _pendingSettings = null; OpenSettings(setTab); }
                    break;
                case "app-setting":   // 앱 쪽 설정(app.json), autoStart 는 시작 프로그램 등록
                    if (!App.DemoMode && root.TryGetProperty("key", out var key) && root.TryGetProperty("value", out var val))
                    {
                        bool on = val.ValueKind == JsonValueKind.True;
                        int num = val.ValueKind == JsonValueKind.Number && val.TryGetInt32(out var n) ? n : 0;
                        var s = App.Settings;
                        bool langChanged = false;
                        try
                        {
                            switch (key.GetString())
                            {
                                case "startMinimized": s.StartMinimized = on; break;
                                case "closeToTray": s.CloseToTray = on; break;
                                case "notifyWaiting": s.NotifyWaiting = on; break;
                                case "notifyDone": s.NotifyDone = on; break;
                                case "notifyDoneMinutes": s.NotifyDoneMinutes = Math.Clamp(num, 1, 600); break;
                                case "notifyAgain": s.NotifyAgain = on; break;
                                case "notifyAgainMinutes": s.NotifyAgainMinutes = Math.Clamp(num, 1, 600); break;
                                case "notifyAgainDone": s.NotifyAgainDone = on; break;
                                case "notifySound": s.NotifySound = on; break;
                                case "quietEnabled": s.QuietEnabled = on; break;
                                case "quietStart": s.QuietStart = Math.Clamp(num, 0, 23); break;
                                case "quietEnd": s.QuietEnd = Math.Clamp(num, 0, 23); break;
                                case "remoteAwayOnLock": s.RemoteAwayOnLock = on; break;
                                case "remoteAwayIdleMinutes": s.RemoteAwayIdleMinutes = Math.Clamp(num, 0, 60); break;
                                case "updateCheck":
                                    s.UpdateCheck = on;
                                    if (on) _ = _updates.CheckAsync();
                                    break;
                                case "updateIntervalHours":
                                    s.UpdateIntervalHours = num is 1 or 5 or 12 ? num : 1;
                                    _updates.SetInterval(TimeSpan.FromHours(s.UpdateIntervalHours));
                                    break;
                                case "autoStart": AutoStart.Set(on); break;
                                case "appIcon":
                                {
                                    var ic = val.ValueKind == JsonValueKind.String ? val.GetString()?.ToLowerInvariant() : null;
                                    if (ic is "a" or "b" or "c") s.AppIcon = ic;
                                    break;
                                }
                                case "sessionTarget":
                                {
                                    var st = val.ValueKind == JsonValueKind.String ? val.GetString()?.ToLowerInvariant() : null;
                                    if (st is "auto" or "vscode" or "desktop" or "terminal") s.SessionTarget = st;
                                    break;
                                }
                                case "language":   // 화면 언어(값은 글자 "ko" | "en") — 저장한 뒤 새 언어로 다시 연다(아래)
                                {
                                    var lang = val.ValueKind == JsonValueKind.String && val.GetString() == "en" ? "en" : "ko";
                                    langChanged = lang != (s.Language == "en" ? "en" : "ko");
                                    s.Language = lang;
                                    break;
                                }
                            }
                            s.Save();
                        }
                        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or System.Security.SecurityException)
                        {
                            MessageBox.Show(this, L.T($"설정을 저장하지 못했습니다.\r\n\r\n{ex.Message}", $"Couldn't save the setting.\r\n\r\n{ex.Message}"),
                                "Claude Office", MessageBoxButton.OK, MessageBoxImage.Warning);
                        }
                        Post(AppSettingsJson());   // 실제로 바뀐 값으로 스위치를 맞춘다
                        if (langChanged) ApplyLanguage();
                    }
                    break;
                case "share":   // 사무실 이름·별명·메모 — 휴대폰에서도 같은 이름으로 보이게 함께 올리고, 사본을 파일로
                    if (!App.DemoMode && root.TryGetProperty("data", out var share) && share.ValueKind == JsonValueKind.Object)
                    {
                        var json = share.GetRawText();
                        ApplyShare(json);
                        SaveShare(json);
                        if (!ReferenceEquals(sender, _widgetWindow))
                            _widgetWindow?.Post("{\"type\":\"share\",\"data\":" + json + "}");
                        if (!ReferenceEquals(sender, _settingsWindow))
                            _settingsWindow?.Post("{\"type\":\"share\",\"data\":" + json + "}");
                        if (sender is not (Microsoft.Web.WebView2.Core.CoreWebView2 or Microsoft.Web.WebView2.Wpf.WebView2) && !ReferenceEquals(sender, Web) && _pageReady)
                            Web.CoreWebView2?.PostWebMessageAsJson("{\"type\":\"share\",\"data\":" + json + "}");
                    }
                    break;
                case "gender-update":
                    {
                        var gVal = root.TryGetProperty("gender", out var g) ? g.GetString() : null;
                        var msg = JsonSerializer.Serialize(new { type = "gender-update", gender = gVal });
                        if (!ReferenceEquals(sender, _widgetWindow))
                            _widgetWindow?.Post(msg);
                        if (!ReferenceEquals(sender, _settingsWindow))
                            _settingsWindow?.Post(msg);
                        if (sender is not (Microsoft.Web.WebView2.Core.CoreWebView2 or Microsoft.Web.WebView2.Wpf.WebView2) && !ReferenceEquals(sender, Web) && _pageReady)
                            Web.CoreWebView2?.PostWebMessageAsJson(msg);
                    }
                    break;
                case "change-app-icon":
                    if (!App.DemoMode && root.TryGetProperty("icon", out var iconProp))
                    {
                        var iconChoice = iconProp.GetString()?.ToLowerInvariant();
                        if (iconChoice is "a" or "b" or "c")
                        {
                            App.Settings.AppIcon = iconChoice;
                            App.Settings.Save();

                            try
                            {
                                var exePath = Environment.ProcessPath;
                                if (!string.IsNullOrEmpty(exePath) && File.Exists(exePath))
                                {
                                    Process.Start(new ProcessStartInfo(exePath) { UseShellExecute = true });
                                }
                            }
                            catch { }
                            ExitApp();
                        }
                    }
                    break;
                case "cloud-setup":   // 점검 도구 전용: 이 PC 의 시험 서버를 쓴다
                    if (!App.DemoMode && root.TryGetProperty("text", out var text))
                        Post(JsonSerializer.Serialize(new { type = "cloud-setup", error = _cloud.Setup(text.GetString() ?? "") }));
                    break;
                case "cloud-phone-edit":
                    if (!App.DemoMode) _cloud.SetPhoneEdit(root.TryGetProperty("value", out var pe) && pe.ValueKind == JsonValueKind.True);
                    break;
                case "widget":
                    if (!App.DemoMode) SetWidget(root.TryGetProperty("value", out var wv) && wv.ValueKind == JsonValueKind.True);
                    break;
                case "widget-size":
                    if (root.TryGetProperty("height", out var wh) && wh.TryGetDouble(out var wheight)) FitWidgetHeight(wheight);
                    break;
                case "pet":
                    if (!App.DemoMode)
                    {
                        var sid = root.TryGetProperty("sid", out var ps) && ps.ValueKind == JsonValueKind.String ? ps.GetString() : null;
                        SetPet(root.TryGetProperty("value", out var pv) && pv.ValueKind == JsonValueKind.True, sid);
                    }
                    break;
                case "pet-session":
                {
                    if (!App.DemoMode)
                    {
                        var raw = root.TryGetProperty("id", out var psi) && psi.ValueKind == JsonValueKind.String ? psi.GetString()
                                : root.TryGetProperty("value", out var psv) && psv.ValueKind == JsonValueKind.String ? psv.GetString()
                                : null;
                        if (raw != null)
                        {
                            App.Settings.PetSessionId = string.IsNullOrWhiteSpace(raw) ? null : raw.Trim();
                            TrySaveSettings();
                            _remote.SetPet(App.Settings.Pet, App.Settings.PetSessionId);
                            Post(AppSettingsJson());
                        }
                    }
                    break;
                }
                case "pet-compact":
                    if (!App.DemoMode && root.TryGetProperty("value", out var pcv))
                    {
                        App.Settings.PetCompact = pcv.ValueKind == JsonValueKind.True;
                        TrySaveSettings();
                        Post(AppSettingsJson());
                    }
                    break;
                case "pet-nobg":
                    if (!App.DemoMode && root.TryGetProperty("value", out var pnb))
                    {
                        App.Settings.PetNoBg = pnb.ValueKind == JsonValueKind.True;
                        TrySaveSettings();
                        _widgetWindow?.ApplyBackdrop(App.Settings.PetNoBg);
                        Post(AppSettingsJson());
                    }
                    break;
                case "pet-topmost":
                    if (!App.DemoMode && root.TryGetProperty("value", out var ptop))
                    {
                        bool on = ptop.ValueKind == JsonValueKind.True;
                        App.Settings.PetTopmost = on;
                        TrySaveSettings();
                        _widgetWindow?.SetTopmost(on);
                        _widgetWindow?.Post(JsonSerializer.Serialize(new { type = "pet-topmost", value = on }));
                        Post(AppSettingsJson());
                    }
                    break;
                case "pet-auto-fit-height":
                    if (!App.DemoMode && root.TryGetProperty("value", out var pafh))
                    {
                        bool on = pafh.ValueKind == JsonValueKind.True;
                        App.Settings.PetAutoFitHeight = on;
                        TrySaveSettings();
                        _widgetWindow?.Post(JsonSerializer.Serialize(new { type = "pet-auto-fit-height", value = on }));
                        Post(AppSettingsJson());
                    }
                    break;
                case "app-mode":
                    if (root.TryGetProperty("mode", out var mElem) && mElem.GetString() is { Length: > 0 } m)
                    {
                        bool initial = root.TryGetProperty("initial", out var ini) && ini.GetBoolean();
                        App.Settings.AppMode = m;
                        TrySaveSettings();
                        _tray?.SetWalkAllowed(m != "office");
                        if (m == "office" && App.Settings.PetWalk) LeaveWalkForOffice();
                        _widgetWindow?.Post(JsonSerializer.Serialize(new { type = "app-mode", mode = m }));
                        if (_widgetWindow != null)
                        {
                            _widgetWindow.ApplyBackdrop(m == "office" ? false : App.Settings.PetNoBg);
                            _widgetWindow.SetAppMode(m, initial);
                        }
                    }
                    break;
                case "widget-size-mode":

                    if (!App.DemoMode && root.TryGetProperty("size", out var wszElem) && wszElem.GetString() is { Length: > 0 } wsz)

                    {

                        App.Settings.WidgetSize = wsz;

                        TrySaveSettings();

                        _widgetWindow?.SetWidgetSize(wsz);

                        Post(JsonSerializer.Serialize(new { type = "widget-size-mode", size = wsz }));

                    }
                    break;
                case "zoom-setting":
                    if (root.TryGetProperty("zoom", out var zElem) && zElem.TryGetInt32(out var zVal))
                    {
                        var zMsg = JsonSerializer.Serialize(new { type = "zoom-setting", zoom = zVal });
                        Post(zMsg);
                    }
                    break;
                case "icon-style":
                    if (root.TryGetProperty("style", out var istElem) && istElem.GetString() is { Length: > 0 } ist)
                    {
                        var iconMsg = JsonSerializer.Serialize(new { type = "icon-style", style = ist });
                        _widgetWindow?.ReloadLanguage();
                        Post(iconMsg);
                    }
                    break;
                case "scanline-setting":
                    {
                        var scMsg = JsonSerializer.Serialize(new
                        {
                            type = "scanline-setting",
                            enabled = root.TryGetProperty("enabled", out var enElem) && enElem.GetBoolean(),
                            style = root.TryGetProperty("style", out var stElem) ? stElem.GetString() : "soft"
                        });
                        Post(scMsg);
                    }
                    break;
                case "pet-backdrop":
                    if (!App.DemoMode && root.TryGetProperty("noBg", out var pbd))
                    {
                        _widgetWindow?.ApplyBackdrop(pbd.ValueKind == JsonValueKind.True);
                    }
                    break;
                case "pet-mode":
                    if (!App.DemoMode && root.TryGetProperty("mode", out var pmd) && pmd.GetString() is { } modeStr
                        && !(modeStr is "shimeji" or "walk" && App.Settings.AppMode == "office"))   // 오피스 모드는 산책을 안 쓴다(화면도 거절)
                    {
                        bool isIsland = modeStr == "island";
                        bool isWalk = modeStr == "shimeji" || modeStr == "walk";
                        App.Settings.PetIsland = isIsland;
                        App.Settings.PetWalk = isWalk;
                        TrySaveSettings();
                        _widgetWindow?.SetPetMode(isIsland, isWalk);
                        var trayMode = !App.Settings.Pet ? TrayIcon.PetTrayMode.None
                            : isIsland ? TrayIcon.PetTrayMode.Island
                            : isWalk ? TrayIcon.PetTrayMode.Walk
                            : TrayIcon.PetTrayMode.Normal;
                        _tray?.SetPetMode(trayMode);
                        Post(AppSettingsJson());
                        _widgetWindow?.Post(JsonSerializer.Serialize(new { type = "pet-mode", mode = modeStr }));
                    }
                    break;
                case "pet-mode-menu":
                    if (!App.DemoMode && _widgetWindow != null)
                    {
                        double left = root.TryGetProperty("left", out var pl) && pl.TryGetDouble(out var dl) ? dl : 0;
                        double top = root.TryGetProperty("top", out var pt) && pt.TryGetDouble(out var dt) ? dt : 0;
                        double right = root.TryGetProperty("right", out var pr) && pr.TryGetDouble(out var dr) ? dr : left + 24;
                        double bottom = root.TryGetProperty("bottom", out var pb) && pb.TryGetDouble(out var db) ? db : top + 24;
                        bool isIsland = root.TryGetProperty("island", out var pi) && pi.GetBoolean();

                        _widgetWindow.ShowPetModeMenu(
                            left, top, right, bottom, isIsland,
                            TurnOnPetNormal,
                            TurnOnPetIsland,
                            TurnOnPetWalk);
                    }
                    break;
                case "pet-say":
                    if (!App.DemoMode && root.TryGetProperty("sid", out var saySid) && root.TryGetProperty("text", out var sayTxt)
                        && saySid.GetString() is { Length: > 0 } sId && sayTxt.GetString() is { Length: > 0 } sText)
                    {
                        bool handOff = root.TryGetProperty("handoff", out var ho) && ho.ValueKind == JsonValueKind.True;   // 일 넘기기는 앞 직원의 답변까지 실어 길다
                        SayFromScreen(sId, sText, handOff ? RemoteHub.MaxHandOff : RemoteHub.MaxText);
                    }
                    break;
                case "sched-add":   // 예약 지시
                    if (!App.DemoMode && root.TryGetProperty("sid", out var scSid) && root.TryGetProperty("text", out var scText)
                        && root.TryGetProperty("at", out var scAt) && scAt.TryGetInt64(out var at))
                    {
                        if (!_schedule.Add(scSid.GetString() ?? "", scText.GetString() ?? "", at, DateTimeOffset.UtcNow))
                            PostChat(new { type = "toast", icon = "⏰", duration = 5000, msg = L.T("예약하지 못했어요 (24시간 안, 모두 20개까지)", "Couldn't schedule it (within 24 hours, up to 20 in total)") });
                        ScheduleChanged();
                    }
                    break;
                case "sched-del":
                    if (!App.DemoMode && root.TryGetProperty("id", out var scId) && scId.GetString() is { Length: > 0 } delId)
                    {
                        _schedule.Remove(delId);
                        ScheduleChanged();
                    }
                    break;
                case "broadcast-say":   // 여러 직원에게 한 번에 — 화면에서 고른 직원에게만
                    if (!App.DemoMode && root.TryGetProperty("text", out var bTxt) && bTxt.GetString() is { Length: > 0 } broadcastText)
                    {
                        var full = new List<string>();
                        foreach (var (sid, entry) in RemoteHub.BroadcastTargets(root, _watcher.LastSnapshot))
                        {
                            if (!_remote.SayFromPc(sid, broadcastText, aiProvider: entry)) { full.Add(sid); continue; }
                            if (!sid.StartsWith("mcp_")) continue;
                            _remote.RegisterMcpSession(sid, entry);
                            _watcher.ApplyVirtualInstruction(sid, broadcastText);
                        }
                        Post(JsonSerializer.Serialize(new { type = "broadcast-result", full }));
                    }
                    break;
                case "pet-cancel-say":
                    if (!App.DemoMode && root.TryGetProperty("sid", out var cancelSid) && cancelSid.GetString() is { Length: > 0 } cSid)
                    {
                        _remote.CancelQueued(cSid);
                    }
                    break;
                case "pet-decide":
                    if (!App.DemoMode && root.TryGetProperty("id", out var askId) && askId.GetString() is { Length: > 0 } aId)
                    {
                        bool? allow = root.TryGetProperty("allow", out var al)
                            ? al.ValueKind == JsonValueKind.True ? true : al.ValueKind == JsonValueKind.False ? false : null
                            : null;
                        var why = root.TryGetProperty("text", out var wt) && wt.ValueKind == JsonValueKind.String ? wt.GetString() : null;
                        _remote.DecideFromPc(aId, allow, why);
                    }
                    break;
                case "pet-open-office":
                    ShowFromTray();
                    if (root.TryGetProperty("id", out var openId) && openId.GetString() is { Length: > 0 } oId)
                        SelectSession(oId);
                    break;
                case "pet-drag":
                    _widgetWindow?.StartDrag();
                    break;
                case "pet-resize-start":
                    if (root.TryGetProperty("edge", out var rse) && rse.GetString() is { } startEdge)
                        _widgetWindow?.OnResizeStart(startEdge);
                    break;
                case "pet-resize-move":
                    if (root.TryGetProperty("edge", out var rme) && rme.GetString() is { } moveEdge
                        && root.TryGetProperty("deltaY", out var rmd) && rmd.TryGetDouble(out var moveDy))
                        _widgetWindow?.OnResizeMove(moveEdge, moveDy);
                    break;
                case "pet-resize-end":
                    if (root.TryGetProperty("edge", out var ree) && ree.GetString() is { } endEdge
                        && root.TryGetProperty("deltaY", out var red) && red.TryGetDouble(out var endDy))
                        _widgetWindow?.OnResizeEnd(endEdge, endDy);
                    break;
                case "pet-restore-height":
                    _widgetWindow?.RestoreSavedHeight();
                    break;

                case "pet-size":
                    if (root.TryGetProperty("height", out var ph) && ph.TryGetDouble(out var pheight))
                    {
                        bool hasAsks = root.TryGetProperty("hasAsks", out var ha) && ha.GetBoolean();
                        _widgetWindow?.FitHeight(pheight, hasAsks);
                    }
                    if (root.TryGetProperty("width", out var pw) && pw.TryGetDouble(out var pwidth))
                        _widgetWindow?.FitWidth(pwidth);
                    break;
                case "notify-test":
                    if (_tray is null) break;
                    _tray.Notify(L.T("✋ 알림 시험", "✋ Test notification"), L.T("이렇게 알려 드려요 — 누르면 창이 열립니다", "This is how you'll be notified — click to open the window"),
                                 silent: !App.Settings.NotifySound, onClick: ShowFromTray);
                    Post(JsonSerializer.Serialize(new { type = "sound", kind = "test" }));
                    break;
                case "update-install":
                    if (!App.DemoMode) StartUpdate();
                    break;
                case "update-check":
                    if (!App.DemoMode) _ = _updates.CheckAsync();
                    break;
                case "open-url":
                    if (root.TryGetProperty("url", out var url)) OpenUrl(url.GetString());
                    break;
                case "chat":   // 대화방: 이 세션의 지난 지시·답변을 기록 파일에서 읽어 화면에 준다
                    if (!App.DemoMode && root.TryGetProperty("id", out var chatEl) && chatEl.GetString() is { Length: > 0 } chatSid)
                        _ = SendChatAsync(chatSid);
                    break;
                case "night":   // 야간 당직의 아침 브리핑
                    if (!App.DemoMode && root.TryGetProperty("from", out var nFrom) && nFrom.TryGetInt64(out var nightFrom)
                        && root.TryGetProperty("to", out var nTo) && nTo.TryGetInt64(out var nightTo))
                        _ = SendNightAsync(nightFrom, nightTo);
                    break;
                case "year":   // 연말 결산
                    if (!App.DemoMode) _ = UpdateYearAsync(show: true);
                    break;
                case "find":   // 모든 대화에서 찾기
                    if (!App.DemoMode && root.TryGetProperty("q", out var fq) && fq.GetString() is { Length: > 0 and <= 200 } findText
                        && root.TryGetProperty("seq", out var fseq) && fseq.TryGetInt32(out var findSeq))
                        _ = FindChatsAsync(findText, findSeq);
                    break;
                case "find-stop":
                    _finding?.Cancel();
                    break;
                case "around":   // 찾은 자리의 앞뒤 대화
                    if (!App.DemoMode && root.TryGetProperty("id", out var arId) && arId.GetString() is { Length: > 0 } arSid
                        && root.TryGetProperty("pos", out var arPos) && arPos.TryGetInt64(out var aroundPos))
                        _ = SendAroundAsync(arSid, aroundPos);
                    break;
                case "open-folder":   // 직원의 작업 폴더 — 화면이 보낸 경로가 아니라 지금 스냅샷에 있는 그 세션의 cwd 만 연다
                    if (!App.DemoMode && root.TryGetProperty("id", out var fid) && CwdOf(fid.GetString()) is { } cwd && Directory.Exists(cwd))
                        Process.Start(new ProcessStartInfo("explorer.exe", $"\"{cwd}\"") { UseShellExecute = true });
                    break;
                case "show-file":   // 고친 파일을 탐색기에서 짚어 준다(열거나 실행하지 않는다). 지금 스냅샷에 있는 그 직원의 파일만
                    if (!App.DemoMode && root.TryGetProperty("id", out var sfId) && root.TryGetProperty("path", out var sfPath)
                        && ChangedFileOf(sfId.GetString(), sfPath.GetString()) is { } changed)
                    {
                        if (!File.Exists(changed))
                            Post(JsonSerializer.Serialize(new { type = "toast", msg = L.T("파일이 없어요. 옮기거나 지웠을 수 있어요.", "The file is gone. It may have been moved or deleted."), icon = "📄", duration = 4000 }));
                        else if (!App.Offscreen)
                            Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{changed}\"") { UseShellExecute = true });
                    }
                    break;
                case "given":   // 건네준 파일이 아직 있는지, 그림이면 작은 그림까지
                    if (!App.DemoMode && root.TryGetProperty("id", out var gvId) && gvId.GetString() is { Length: > 0 } givenSid)
                        _ = SendGivenAsync(givenSid);
                    break;
                case "show-given":   // 건네준 파일을 탐색기에서 짚어 준다(열거나 실행하지 않는다)
                    if (!App.DemoMode && root.TryGetProperty("id", out var sgId) && sgId.GetString() is { Length: > 0 } sgSid && root.TryGetProperty("path", out var sgPath)
                        && GivenBy(sgSid).Contains(sgPath.GetString() ?? ""))
                    {
                        if (SaidLinks.OnDisk(sgPath.GetString()) is not { } given)
                            Post(JsonSerializer.Serialize(new { type = "toast", msg = L.T("파일이 없어요. 옮기거나 지웠을 수 있어요.", "The file is gone. It may have been moved or deleted."), icon = "📄" }));
                        else if (!App.Offscreen)
                            Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{given}\"") { UseShellExecute = true });
                    }
                    break;
                case "refs":   // 답에 적힌 것 중 정말 있는 파일만 누를 수 있게 — 화면이 묻고 앱이 골라 준다
                    if (!App.DemoMode && root.TryGetProperty("id", out var rfId) && rfId.GetString() is { Length: > 0 } refSid
                        && root.TryGetProperty("refs", out var rfs) && rfs.ValueKind == JsonValueKind.Array)
                        _ = SendRefsAsync(refSid, rfs.EnumerateArray().Take(300).Select(x => x.GetString()).OfType<string>().ToList());
                    break;
                case "open-said":   // 답에 적힌 주소는 브라우저로, 파일은 탐색기에서 짚어 준다(열거나 실행하지 않는다)
                    if (!App.DemoMode && root.TryGetProperty("id", out var osId) && osId.GetString() is { Length: > 0 } saidSid
                        && root.TryGetProperty("ref", out var osRef) && osRef.GetString() is { Length: > 0 } said)
                        OpenSaid(saidSid, said);
                    break;
                case "new-chat":   // 새 직원 부르기: 새 콘솔 창에 Claude Code 를 연다
                    if (!App.DemoMode && root.TryGetProperty("cwd", out var ncCwd) && ncCwd.GetString() is { Length: > 0 } newCwd)
                        OpenNewChat(newCwd, root.TryGetProperty("text", out var ncText) ? ncText.GetString() : null);
                    break;
                case "pick-folder":
                    if (!App.DemoMode && !App.Offscreen) PickFolder();
                    break;
                case "focus-session":   // 이 세션이 돌아가는 VS Code·터미널 창을 찾아 맨 앞으로 가져온다
                    if (!App.DemoMode && !App.Offscreen && root.TryGetProperty("id", out var fsid) && fsid.GetString() is { Length: > 0 } targetSid)
                    {
                        FocusSessionWindow(targetSid);
                        SelectSession(targetSid);
                    }
                    break;
                case "stop-session":   // 진행 중인 세션에 작업 중단(Ctrl+C) 신호를 보낸다
                    if (!App.DemoMode && !App.Offscreen && root.TryGetProperty("id", out var stid) && stid.GetString() is { Length: > 0 } stopSid)
                    {
                        StopSession(stopSid);
                    }
                    break;
                case "share-export":
                    if (!App.DemoMode) ExportShare();
                    break;
                case "share-import":
                    if (!App.DemoMode) ImportShare();
                    break;
                case "reset-settings":
                    if (!App.DemoMode) ResetSettings();
                    break;
                case "report-issue":
                    OpenUrl(IssueUrl());
                    break;
                case "open-data-dir":
                    if (!App.DemoMode)
                    {
                        Directory.CreateDirectory(App.DataDir);
                        Process.Start(new ProcessStartInfo("explorer.exe", $"\"{App.DataDir}\"") { UseShellExecute = true });
                    }
                    break;
                case "cloud-enable":
                    if (!App.DemoMode) _cloud.SetEnabled(root.TryGetProperty("value", out var on) && on.ValueKind == JsonValueKind.True);
                    break;
                case "cloud-rekey":
                    if (!App.DemoMode && MessageBox.Show(this,
                            L.T("휴대폰 연결용 열쇠(암호 키)를 새로 만들까요?\r\n\r\n지금 휴대폰에 열려 있는 화면은 더 이상 해독하지 못하고, QR을 다시 찍어야 합니다.\r\n" +
                                "QR이나 주소가 다른 사람에게 보였을 때 쓰세요.",
                                "Make a new key (encryption key) for the phone connection?\r\n\r\nPhones that have the page open can no longer decrypt it and must scan the QR again.\r\n" +
                                "Use this if someone else saw the QR code or link."),
                            L.T("Claude Office — 휴대폰 연결", "Claude Office — Phone connection"), MessageBoxButton.OKCancel, MessageBoxImage.Question) == MessageBoxResult.OK)
                        _cloud.Rekey();
                    break;
                case "topmost":
                    // 작게 보기 중에는 늘 맨 위(나오면 화면이 이 설정을 다시 보낸다)
                    Topmost = App.Settings.Widget || (root.TryGetProperty("value", out var v) && v.ValueKind == JsonValueKind.True);
                    break;
                case "open-mcp-guide": ShowMcpGuideWindow(); break;
                case "uninstall-mcp": UninstallMcpFromSettings(); break;
                case "scan-ai-platforms":
                    {
                        bool silent = root.TryGetProperty("silent", out var sProp) && sProp.ValueKind == JsonValueKind.True;
                        SendAiPlatforms(silent);
                    }
                    break;
                                case "bgm-control":
                    {
                        var bgmAct = root.TryGetProperty("action", out var aProp) ? aProp.GetString() : null;
                        var bgmVal = root.TryGetProperty("value", out var vProp) && vProp.ValueKind == JsonValueKind.True;
                        var bgmSrc = root.TryGetProperty("source", out var sProp) ? sProp.GetString() : null;
                        int? bgmTrk = root.TryGetProperty("trackId", out var tProp) && tProp.TryGetInt32(out var tid) ? tid : null;
                        int? bgmVol = root.TryGetProperty("volume", out var volProp) && volProp.TryGetInt32(out var vv) ? vv : null;
                        bool? bgmMuted = root.TryGetProperty("muted", out var mutProp) && (mutProp.ValueKind == JsonValueKind.True || mutProp.ValueKind == JsonValueKind.False) ? mutProp.GetBoolean() : null;
                        int? bgmDir = root.TryGetProperty("dir", out var dirProp) && dirProp.TryGetInt32(out var dv) ? dv : null;
                        Web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(new
                        {
                            type = "bgm-control",
                            action = bgmAct,
                            value = bgmVal,
                            source = bgmSrc,
                            trackId = bgmTrk,
                            volume = bgmVol,
                            muted = bgmMuted,
                            dir = bgmDir
                        }));
                    }
                    break;
                case "configure-platform-mcp":
                    if (root.TryGetProperty("id", out var platIdProp))
                    {
                        var platId = platIdProp.GetString() ?? "";
                        var customPath = root.TryGetProperty("path", out var pProp) ? pProp.GetString() : null;
                        var ok = Mcp.AiPlatformManager.ConfigurePlatform(platId, customPath);
                        if (ok)
                        {
                            SendAiPlatforms(silent: true);
                            Post(JsonSerializer.Serialize(new { type = "toast", msg = L.T($"{platId} 연동이 등록되었습니다!", $"{platId} integration configured!"), icon = "✅", duration = 4000 }));
                        }
                    }
                    break;
                case "unconfigure-platform-mcp":
                    if (root.TryGetProperty("id", out var unPlatIdProp))
                    {
                        var platId = unPlatIdProp.GetString() ?? "";
                        var customPath = root.TryGetProperty("path", out var pProp) ? pProp.GetString() : null;
                        var ok = Mcp.AiPlatformManager.UnconfigurePlatform(platId, customPath);
                        if (ok)
                        {
                            SendAiPlatforms(silent: true);
                            Post(JsonSerializer.Serialize(new { type = "toast", msg = L.T($"{platId} 연동이 해제되었습니다.", $"{platId} integration removed."), icon = "ℹ️", duration = 4000 }));
                        }
                    }
                    break;
                case "seat-ai":   // 연결해 둔 AI 를 자리에 앉힌다(하지 않은 일을 적지 않는다)
                    {
                        var ai = root.TryGetProperty("ai", out var aProp) ? aProp.GetString() : null;
                        if (string.IsNullOrWhiteSpace(ai)) break;
                        var name = GetPlatformDisplayName(ai, root.TryGetProperty("name", out var nProp) && nProp.GetString() is { Length: > 0 } n ? n : ai);
                        _hooks.SeatAi(ai, name);
                        if (!(root.TryGetProperty("silent", out var silProp) && silProp.ValueKind == JsonValueKind.True))
                            Post(JsonSerializer.Serialize(new { type = "toast", msg = L.T($"{name} 직원이 자리에 앉았어요.", $"{name} took a seat."), icon = "🪑", duration = 4000 }));
                    }
                    break;
                case "hooks":   // Claude Code 연결·해제(상태 알림과 휴대폰 지시·승인을 한 번에)
                    if (!App.DemoMode) ToggleHooks();
                    break;
                case "window":   // 설정 "표시 기간"(시간). 화면이 저장해 두고 시작할 때마다 다시 보낸다
                    if (root.TryGetProperty("hours", out var h) && h.TryGetDouble(out var hours))
                        _watcher.SetWindow(TimeSpan.FromHours(Math.Clamp(hours, 1, 24 * 7)));
                    break;
            }
        }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException)
        {
            // 모르는 메시지는 무시
        }
    }

    // ───────────────────────── 별명·메모 내보내기/가져오기 · 설정 초기화 · 문제 보고 ─────────────────────────

    private void ExportShare()
    {
        var dlg = new Microsoft.Win32.SaveFileDialog
        {
            Title = L.T("별명·메모 내보내기", "Export nicknames & memos"),
            FileName = $"claude-office-notes-{DateTime.Now:yyyyMMdd}.json",
            Filter = L.T("JSON 파일|*.json", "JSON files|*.json"),
        };
        if (dlg.ShowDialog(this) != true) return;
        try
        {
            File.WriteAllText(dlg.FileName, LoadShare() ?? "{\"office\":\"\",\"notes\":{}}", new System.Text.UTF8Encoding(false));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            MessageBox.Show(this, L.T($"저장하지 못했습니다.\r\n\r\n{ex.Message}", $"Couldn't save.\r\n\r\n{ex.Message}"), "Claude Office", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
    }

    /// <summary>내보낸 파일을 읽어 화면에 넘긴다 — 화면이 고친 시각(t) 기준으로 합친다(이 PC에 없거나 파일 쪽이 더 나중 것만).</summary>
    private void ImportShare()
    {
        var dlg = new Microsoft.Win32.OpenFileDialog { Title = L.T("별명·메모 가져오기", "Import nicknames & memos"), Filter = L.T("JSON 파일|*.json", "JSON files|*.json") };
        if (dlg.ShowDialog(this) != true) return;
        string text;
        int count;
        try
        {
            text = File.ReadAllText(dlg.FileName);
            using var doc = JsonDocument.Parse(text);
            if (doc.RootElement.ValueKind != JsonValueKind.Object || !doc.RootElement.TryGetProperty("notes", out var notes) || notes.ValueKind != JsonValueKind.Object)
                throw new InvalidDataException(L.T("Claude Office 에서 내보낸 별명·메모 파일이 아닙니다.", "This is not a nickname & memo file exported from Claude Office."));
            count = notes.EnumerateObject().Count();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidDataException)
        {
            MessageBox.Show(this, L.T($"가져오지 못했습니다.\r\n\r\n{ex.Message}", $"Couldn't import.\r\n\r\n{ex.Message}"), "Claude Office", MessageBoxButton.OK, MessageBoxImage.Warning);
            return;
        }
        Post("{\"type\":\"share\",\"data\":" + text + "}");
        MessageBox.Show(this, L.T($"별명·메모 {count}개를 읽었습니다. 이 PC에 없거나 파일 쪽이 더 나중에 고친 것만 반영합니다.",
                                  $"Read {count} nicknames & memos. Only the ones missing on this PC or edited later in the file are applied."),
            "Claude Office", MessageBoxButton.OK, MessageBoxImage.Information);
    }

    /// <summary>화면·알림·창 설정을 처음 값으로. 별명·메모·사무실 이름·휴대폰 보기 설정·자동 실행은 그대로 둔다.</summary>
    private void ResetSettings()
    {
        if (MessageBox.Show(this,
                L.T("설정을 처음 값으로 되돌릴까요?\r\n\r\n직원 표시·창·알림·새 버전 알림 설정이 처음 값이 됩니다.\r\n" +
                    "별명·메모, 사무실 이름, 팀 이름·순서, 모은 코인·업적, 화면 언어, 휴대폰 보기 설정, 훅 연결, Windows 자동 실행은 그대로 둡니다.",
                    "Restore the default settings?\r\n\r\nEmployee display, window, notification and update alert settings go back to defaults.\r\n" +
                    "Nicknames, memos, the office name, team names and order, coins, achievements, phone view, hooks, language and Windows startup stay as they are."),
                L.T("Claude Office — 설정 초기화", "Claude Office — Reset settings"), MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK)
            return;
        bool wasWidget = App.Settings.Widget;
        App.Settings.StartMinimized = false;
        App.Settings.CloseToTray = true;
        App.Settings.NotifyWaiting = App.Settings.NotifyDone = App.Settings.NotifySound = App.Settings.NotifyAgain = true;
        App.Settings.NotifyDoneMinutes = App.Settings.NotifyAgainMinutes = 10;
        App.Settings.NotifyAgainDone = false;
        App.Settings.QuietEnabled = false;
        App.Settings.QuietStart = 22;
        App.Settings.QuietEnd = 8;
        App.Settings.UpdateCheck = true;
        if (wasWidget) SetWidget(false);
        App.Settings.PetCompact = App.Settings.PetNoBg = false;
        _widgetWindow?.ApplyBackdrop(false);
        if (App.Settings.Pet) SetPet(false, "");
        else App.Settings.PetSessionId = null;
        Topmost = false;
        TrySaveSettings();
        Post("{\"type\":\"reset\"}");   // 화면이 자기 설정(localStorage)을 지우고 다시 읽는다
        Post(AppSettingsJson());
    }

    /// <summary>GitHub 이슈 작성 화면 — 버전·Windows·WebView2 정보만 미리 채운다(오류 기록은 사용자가 확인하고 붙이게).</summary>
    private string IssueUrl()
    {
        string webview;
        try { webview = CoreWebView2Environment.GetAvailableBrowserVersionString(); }
        catch (WebView2RuntimeNotFoundException) { webview = L.T("없음", "none"); }
        bool hasErrorLog = File.Exists(Path.Combine(App.DataDir, "error.log"));
        var body = L.En
            ? "**What happened?**\n\n\n**How can it be reproduced?**\n\n\n---\n" +
              $"- Version: {App.Version}\n- Windows: {Environment.OSVersion.Version}\n- WebView2: {webview}\n" +
              $"- Hooks: {(HookSetup.IsInstalled() ? "connected" : "not connected")} · Git Bash: {(HookSetup.FindGitBash() != null ? "yes" : "no")}\n" +
              (hasErrorLog ? "- Error log: please paste the relevant part of error.log in the data folder (⚙️ → About → Data folder) — check it first, it may contain folder paths and your user name\n" : "")
            : "**무슨 일이 있었나요?**\n\n\n**어떻게 하면 다시 생기나요?**\n\n\n---\n" +
              $"- 버전: {App.Version}\n- Windows: {Environment.OSVersion.Version}\n- WebView2: {webview}\n" +
              $"- 훅: {(HookSetup.IsInstalled() ? "연결됨" : "안 됨")} · Git Bash: {(HookSetup.FindGitBash() != null ? "있음" : "없음")}\n" +
              (hasErrorLog ? "- 오류 기록: 데이터 폴더(⚙️ → 정보 → 데이터 폴더)의 error.log 에서 관련 부분을 붙여 주세요 — 폴더 경로·사용자 이름이 들어 있을 수 있으니 확인 후\n" : "");
        return $"https://github.com/{UpdateChecker.Repo}/issues/new?body={Uri.EscapeDataString(body)}";
    }

    private readonly HashSet<string> _pickedFolders = new(StringComparer.OrdinalIgnoreCase);

    private void PickFolder()
    {
        var dlg = new Microsoft.Win32.OpenFolderDialog { Title = L.T("새 직원이 일할 폴더", "Folder for the new employee") };
        if (dlg.ShowDialog(this) != true) return;
        _pickedFolders.Add(dlg.FolderName);
        PostChat(new { type = "folder", path = dlg.FolderName });
    }

    /// <summary>새 Claude Code 세션을 연다. 폴더는 지금 사무실에 있는 직원의 작업 폴더나 폴더 고르기 창에서 고른 것만 받는다.</summary>
    private void OpenNewChat(string cwd, string? text)
    {
        void Done(bool ok, string msg) => PostChat(new { type = "new-chat", ok, msg });
        if (!_pickedFolders.Contains(cwd) && !SnapshotFolders().Contains(cwd, StringComparer.OrdinalIgnoreCase) || !Directory.Exists(cwd))
        {
            Done(false, L.T("그 폴더를 찾을 수 없어요. 다시 골라 주세요", "That folder can't be found. Pick another one"));
            return;
        }
        if (ClaudeLauncher.FindExe() is not { } exe)
        {
            Done(false, L.T("이 PC에서 claude 명령을 찾지 못했어요. Claude Code(터미널용)를 설치해 주세요", "The claude command was not found on this PC. Install Claude Code for the terminal"));
            return;
        }
        if (text?.Length > RemoteHub.MaxHandOff) text = text[..RemoteHub.MaxHandOff];
        try
        {
            var psi = ClaudeLauncher.StartInfo(exe, cwd, text);
            psi.CreateNoWindow = App.Offscreen;   // 화면 밖 시험에서는 콘솔 창도 띄우지 않는다
            using var p = Process.Start(psi);
            Done(true, L.T("새 창에서 Claude를 열었어요. 처음 여는 폴더면 그 창에서 신뢰할지 물어봐요", "Opened Claude in a new window. For a new folder, it first asks there whether you trust it"));
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException or IOException)
        {
            Done(false, L.T("Claude를 열지 못했어요: ", "Couldn't open Claude: ") + ex.Message);
        }
    }

    private List<string> SnapshotFolders()
    {
        if (_watcher.LastSnapshot is not { } snap) return [];
        using var doc = JsonDocument.Parse(snap);
        return doc.RootElement.GetProperty("sessions").EnumerateArray()
            .Select(s => s.TryGetProperty("cwd", out var c) ? c.GetString() : null).OfType<string>().ToList();
    }

    private string? CwdOf(string? id)
    {
        if (id is null || _watcher.LastSnapshot is not { } snap) return null;
        using var doc = JsonDocument.Parse(snap);
        foreach (var s in doc.RootElement.GetProperty("sessions").EnumerateArray())
            if (s.GetProperty("id").GetString() == id)
                return s.TryGetProperty("cwd", out var c) ? c.GetString() : null;
        return null;
    }

    /// <summary>화면이 보낸 경로가 그 직원이 고친 파일 목록에 있을 때만 돌려준다.</summary>
    private string? ChangedFileOf(string? id, string? path)
    {
        if (id is null || path is null || _watcher.LastSnapshot is not { } snap) return null;
        using var doc = JsonDocument.Parse(snap);
        foreach (var s in doc.RootElement.GetProperty("sessions").EnumerateArray())
            if (s.GetProperty("id").GetString() == id && s.TryGetProperty("changes", out var c))
                return c.GetProperty("files").EnumerateArray().Select(f => f.GetProperty("path").GetString()).FirstOrDefault(p => p == path);
        return null;
    }

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    private readonly SemaphoreSlim _deliverLock = new(1, 1);
    private static readonly HashSet<string> BrowserProcesses = new(StringComparer.OrdinalIgnoreCase)
    {
        "chrome", "msedge", "firefox", "whale", "brave", "opera", "vivaldi", "arc"
    };

    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Auto)]
    private static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [System.Runtime.InteropServices.DllImport("user32.dll", SetLastError = true, CharSet = System.Runtime.InteropServices.CharSet.Auto)]
    private static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder lpClassName, int nMaxCount);

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    private const byte VK_CONTROL = 0x11;
    private const byte VK_V = 0x56;
    private const byte VK_L = 0x4C;
    private const byte VK_RETURN = 0x0D;
    private const uint KEYEVENTF_KEYUP = 0x0002;

    private static readonly HashSet<string> TerminalOrIdeProcesses = new(StringComparer.OrdinalIgnoreCase)
    {
        "Antigravity", "Code", "Cursor", "Windsurf", "ChatGPT", "WindowsTerminal", "pwsh", "powershell", "cmd",
        "mintty", "wezterm-gui", "alacritty", "wt", "devenv", "rider64", "idea64", "claude", "aider", "node", "Local AI Studio", "DeepSeek", "ollama",
    };

    /// <summary>
    /// 외부 AI 세션(Antigravity, Cursor, Windsurf, ChatGPT 등)에 지시를 보냈을 때,
    /// 실행 중인 해당 AI 프로그램 창을 활성화하고 클립보드 붙여넣기(Ctrl+V) 및 전송(Enter)을 수행하여
    /// 대기 중인 채팅 세션에 지시 메시지가 즉시 입력되도록 전달한다.
    /// </summary>
    private async Task DeliverToExternalAiWindowAsync(string sid, string text)
    {
        if (App.Offscreen || string.IsNullOrWhiteSpace(text)) return;

        await _deliverLock.WaitAsync();
        try
        {
            string? entry = null;
            string? cwd = null;
            if (_watcher.LastSnapshot is { } snap)
            {
                try
                {
                    using var doc = JsonDocument.Parse(snap);
                    foreach (var s in doc.RootElement.GetProperty("sessions").EnumerateArray())
                    {
                        if (s.GetProperty("id").GetString() == sid)
                        {
                            entry = s.TryGetProperty("entry", out var e) ? e.GetString() : null;
                            cwd = s.TryGetProperty("cwd", out var c) ? c.GetString() : null;
                            break;
                        }
                    }
                }
                catch { }
            }

            // 알 수 없는 entry를 무조건 Antigravity로 오매칭하지 않도록 차단
            var entryLower = entry?.Trim().ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(entryLower)) return;

            var (targetProcNames, targetTitleKeywords) = entryLower switch
            {
                "antigravity" or "gemini" => (new[] { "Antigravity" }, new[] { "Antigravity" }),
                "cursor" => (new[] { "Cursor" }, new[] { "Cursor" }),
                "windsurf" => (new[] { "Windsurf" }, new[] { "Windsurf" }),
                "chatgpt" => (new[] { "ChatGPT" }, new[] { "ChatGPT" }),
                "deepseek" or "ollama" => (new[] { "Local AI Studio", "DeepSeek", "ollama" }, new[] { "Local AI", "DeepSeek", "Ollama" }),
                "claude-desktop" => (new[] { "Claude" }, new[] { "Claude" }),
                _ => (new[] { entryLower }, new[] { entryLower })
            };
            string targetProc = targetProcNames[0];

            uint selfPid = (uint)Environment.ProcessId;
            IntPtr bestHwnd = IntPtr.Zero;
            int bestScore = 0;
            var sb = new System.Text.StringBuilder(512);
            var cb = new System.Text.StringBuilder(256);

            var targetPids = new HashSet<uint>();
            try
            {
                foreach (var pName in targetProcNames)
                {
                    foreach (var p in Process.GetProcessesByName(pName))
                    {
                        using (p) { targetPids.Add((uint)p.Id); }
                    }
                }
            }
            catch { }

            _remote.Log("deliver-start", sid, $"target={string.Join(",", targetProcNames)}, pids={targetPids.Count}");

            EnumWindows((hWnd, _) =>
            {
                if (!IsWindowVisible(hWnd)) return true;
                GetWindowThreadProcessId(hWnd, out uint pid);
                if (pid == 0 || pid == selfPid) return true;

                bool pidMatch = targetPids.Contains(pid);

                bool isIconic = IsIconic(hWnd);
                RECT rc;
                GetWindowRect(hWnd, out rc);
                if (!isIconic && ((rc.Right - rc.Left) < 300 || (rc.Bottom - rc.Top) < 200))
                    return true;

                sb.Clear();
                GetWindowText(hWnd, sb, sb.Capacity);
                var wTitle = sb.ToString();

                bool titleMatch = targetTitleKeywords.Any(k => wTitle.Contains(k, StringComparison.OrdinalIgnoreCase));

                // 대상 AI 프로세스 또는 대상 AI 윈도우 타이틀과 일치하지 않는 창(Claude 등)은 절대 매칭 금지!
                if (!pidMatch && !titleMatch) return true;

                // 프로세스 불일치 시 일반 웹 브라우저(Chrome/Edge 등) 탭 제목에 키워드가 있다고 오매칭되는 것 방지
                if (!pidMatch)
                {
                    string procName = "";
                    try { using var proc = Process.GetProcessById((int)pid); procName = proc.ProcessName; }
                    catch { }
                    if (BrowserProcesses.Contains(procName)) return true;
                }

                cb.Clear();
                GetClassName(hWnd, cb, cb.Capacity);
                var className = cb.ToString();

                int score = 0;
                if (pidMatch) score += 100;
                if (titleMatch) score += 80;

                if (className.Equals("Chrome_WidgetWin_1", StringComparison.OrdinalIgnoreCase))
                    score += 30;

                if (!string.IsNullOrWhiteSpace(cwd) && wTitle.Contains(cwd, StringComparison.OrdinalIgnoreCase))
                    score += 40;

                if (!isIconic) score += 10;

                if (score > bestScore)
                {
                    bestScore = score;
                    bestHwnd = hWnd;
                }
                return true;
            }, IntPtr.Zero);

            _remote.Log("deliver-end", sid, $"best=0x{bestHwnd:X}, score={bestScore}");
            if (bestHwnd == IntPtr.Zero || bestScore <= 0)
            {
                Post(JsonSerializer.Serialize(new
                {
                    type = "toast",
                    msg = $"실행 중인 {targetProc} 작업창을 찾을 수 없습니다. (프로그램이 켜져 있는지 확인해주세요)",
                    icon = "⚠️"
                }));
                return;
            }

            try
            {
                _remote.Log("deliver-window", sid, $"target={targetProc}, hwnd=0x{bestHwnd:X}");

                for (int i = 0; i < 5; i++)
                {
                    try { Clipboard.SetDataObject(text, true); break; }
                    catch { await Task.Delay(30); }
                }

                uint targetThread = GetWindowThreadProcessId(bestHwnd, out _);
                uint curThread = GetCurrentThreadId();
                bool attached = false;
                if (targetThread != 0 && targetThread != curThread)
                    attached = AttachThreadInput(curThread, targetThread, true);

                try
                {
                    if (IsIconic(bestHwnd)) ShowWindow(bestHwnd, 9); // SW_RESTORE
                    ShowWindow(bestHwnd, 5); // SW_SHOW
                    SetForegroundWindow(bestHwnd);
                    BringWindowToTop(bestHwnd);
                }
                finally
                {
                    if (attached) AttachThreadInput(curThread, targetThread, false);
                }

                await Task.Delay(250);

                // 실제 포그라운드 창이 대상 창으로 전환되었는지 검증 (실패 시 엉뚱한 창에 Ctrl+V/Enter 오입력 방지)
                if (GetForegroundWindow() != bestHwnd)
                {
                    _remote.Log("deliver-focus-fail", sid, $"target={targetProc}, fg=0x{GetForegroundWindow():X}, best=0x{bestHwnd:X}");
                    Post(JsonSerializer.Serialize(new
                    {
                        type = "toast",
                        msg = $"{targetProc} 창 활성화에 실패했습니다. 지시가 클립보드에 복사되었으니 직접 붙여넣어 주세요.",
                        icon = "📋"
                    }));
                    return;
                }

                // Cursor / Windsurf: 먼저 Ctrl + L 로 AI 채팅/에이전트 입력창에 포커스를 맞춤
                if (targetProc.Equals("Cursor", StringComparison.OrdinalIgnoreCase) ||
                    targetProc.Equals("Windsurf", StringComparison.OrdinalIgnoreCase))
                {
                    keybd_event(VK_CONTROL, 0, 0, UIntPtr.Zero);
                    keybd_event(VK_L, 0, 0, UIntPtr.Zero);
                    await Task.Delay(50);
                    keybd_event(VK_L, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
                    keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
                    await Task.Delay(200);
                }

                // Ctrl + V
                keybd_event(VK_CONTROL, 0, 0, UIntPtr.Zero);
                keybd_event(VK_V, 0, 0, UIntPtr.Zero);
                await Task.Delay(50);
                keybd_event(VK_V, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
                keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);

                await Task.Delay(150);

                // Enter
                keybd_event(VK_RETURN, 0, 0, UIntPtr.Zero);
                await Task.Delay(50);
                keybd_event(VK_RETURN, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);

                // 창 붙여넣기 전달 완료 후 MCP 대기열을 정리하여 중복 전달 방지
                _remote.MarkDeliveredFromWindow(sid, text);
            }
            catch { }
        }
        finally
        {
            _deliverLock.Release();
        }
    }

    /// <summary>세션의 작업 폴더명·세션명·실행 위치(VS Code/Claude 데스크톱/터미널/외부 AI)를 바탕으로 해당 실행 창을 찾아 맨 앞으로 활성화한다.</summary>
    private void FocusSessionWindow(string? id)
    {
        if (string.IsNullOrEmpty(id) || _watcher.LastSnapshot is not { } snap) return;
        string? cwd = null, name = null, title = null, entry = null, team = null;
        try
        {
            using var doc = JsonDocument.Parse(snap);
            foreach (var s in doc.RootElement.GetProperty("sessions").EnumerateArray())
            {
                if (s.GetProperty("id").GetString() != id) continue;
                cwd = s.TryGetProperty("cwd", out var c) ? c.GetString() : null;
                name = s.TryGetProperty("name", out var n) ? n.GetString() : null;
                title = s.TryGetProperty("title", out var t) ? t.GetString() : null;
                entry = s.TryGetProperty("entry", out var e) ? e.GetString() : null;
                team = s.TryGetProperty("team", out var tm) ? tm.GetString() : null;
                break;
            }
        }
        catch { return; }

        var leaf = !string.IsNullOrWhiteSpace(cwd)
            ? Path.GetFileName(cwd.TrimEnd('\\', '/'))
            : (!string.IsNullOrWhiteSpace(team) ? team.Split('/').LastOrDefault() : null);

        var pref = App.Settings.SessionTarget?.ToLowerInvariant() ?? "auto";
        var entryLower = entry?.ToLowerInvariant() ?? "";
        bool isClaudeSession = string.IsNullOrWhiteSpace(entryLower)
            || entryLower.StartsWith("claude", StringComparison.OrdinalIgnoreCase)
            || entryLower.StartsWith("vscode", StringComparison.OrdinalIgnoreCase)
            || entryLower.StartsWith("cli", StringComparison.OrdinalIgnoreCase);
        bool isExternalAi = !isClaudeSession;

        bool isDeepSeek = entryLower is "deepseek" or "ollama";
        bool isAntigravity = entryLower is "antigravity" or "gemini";
        bool isCursor = entryLower is "cursor";
        bool isWindsurf = entryLower is "windsurf";
        bool isChatGpt = entryLower is "chatgpt";

        bool isVsCodeEntry = !isExternalAi && entry != null && entry.Contains("vscode", StringComparison.OrdinalIgnoreCase);
        bool isDesktopEntry = !isExternalAi && entry != null && (entry.Contains("desktop", StringComparison.OrdinalIgnoreCase)
                                            || entry.Contains("app", StringComparison.OrdinalIgnoreCase)
                                            || entry.Equals("claude", StringComparison.OrdinalIgnoreCase));
        bool isCliEntry = !isExternalAi && entry != null && entry.Contains("cli", StringComparison.OrdinalIgnoreCase);

        bool preferDesktop = !isExternalAi && (pref == "desktop" || (pref == "auto" && isDesktopEntry));
        bool preferVsCode = !isExternalAi && (pref == "vscode" || (pref == "auto" && isVsCodeEntry));
        bool preferTerminal = !isExternalAi && (pref == "terminal" || (pref == "auto" && isCliEntry));

        uint selfPid = (uint)Environment.ProcessId;
        IntPtr bestHwnd = IntPtr.Zero;
        int bestScore = 0;
        string bestProcName = "";
        var sb = new System.Text.StringBuilder(512);

        EnumWindows((hWnd, _) =>
        {
            if (!IsWindowVisible(hWnd)) return true;
            GetWindowThreadProcessId(hWnd, out uint pid);
            if (pid == 0 || pid == selfPid) return true;
            sb.Clear();
            if (GetWindowText(hWnd, sb, sb.Capacity) <= 0) return true;
            var wTitle = sb.ToString();

            string procName = "";
            try { using var proc = Process.GetProcessById((int)pid); procName = proc.ProcessName; }
            catch { }

            bool isTermOrIde = TerminalOrIdeProcesses.Contains(procName);
            bool isClaudeProc = procName.Equals("Claude", StringComparison.OrdinalIgnoreCase);
            bool isVsCodeProc = procName is "Code" or "Cursor" or "Windsurf";
            bool isTermProc = procName is "WindowsTerminal" or "pwsh" or "powershell" or "cmd" or "mintty" or "wezterm-gui" or "alacritty" or "wt";
            bool isDeepSeekProc = procName is "Local AI Studio" or "DeepSeek" or "ollama";

            int score = 0;

            if (isExternalAi)
            {
                if (isDeepSeek)
                {
                    if (isDeepSeekProc) score += 100;
                    if (wTitle.Contains("Local AI", StringComparison.OrdinalIgnoreCase) ||
                        wTitle.Contains("DeepSeek", StringComparison.OrdinalIgnoreCase) ||
                        wTitle.Contains("Ollama", StringComparison.OrdinalIgnoreCase))
                        score += 80;
                }
                else if (isAntigravity)
                {
                    if (procName.Equals("Antigravity", StringComparison.OrdinalIgnoreCase)) score += 100;
                    if (wTitle.Contains("Antigravity", StringComparison.OrdinalIgnoreCase)) score += 80;
                }
                else if (isCursor)
                {
                    if (procName.Equals("Cursor", StringComparison.OrdinalIgnoreCase)) score += 100;
                    if (wTitle.Contains("Cursor", StringComparison.OrdinalIgnoreCase)) score += 80;
                }
                else if (isWindsurf)
                {
                    if (procName.Equals("Windsurf", StringComparison.OrdinalIgnoreCase)) score += 100;
                    if (wTitle.Contains("Windsurf", StringComparison.OrdinalIgnoreCase)) score += 80;
                }
                else if (isChatGpt)
                {
                    if (procName.Equals("ChatGPT", StringComparison.OrdinalIgnoreCase)) score += 100;
                    if (wTitle.Contains("ChatGPT", StringComparison.OrdinalIgnoreCase)) score += 80;
                }
                else
                {
                    if (procName.Equals(entryLower, StringComparison.OrdinalIgnoreCase)) score += 100;
                    if (wTitle.Contains(entryLower, StringComparison.OrdinalIgnoreCase)) score += 80;
                }
            }
            else
            {
                if (!string.IsNullOrWhiteSpace(cwd) && wTitle.Contains(cwd, StringComparison.OrdinalIgnoreCase))
                    score += 100;
                if (!string.IsNullOrWhiteSpace(leaf) && leaf.Length >= 2 && wTitle.Contains(leaf, StringComparison.OrdinalIgnoreCase))
                    score += 60;
                if (!string.IsNullOrWhiteSpace(name) && name.Length >= 2 && wTitle.Contains(name, StringComparison.OrdinalIgnoreCase))
                    score += 45;
                if (!string.IsNullOrWhiteSpace(title) && title.Length >= 2 && wTitle.Contains(title, StringComparison.OrdinalIgnoreCase))
                    score += 35;

                if (isTermOrIde)
                {
                    score += 20;

                    if (preferDesktop && isClaudeProc) score += 50;
                    else if (preferVsCode && isVsCodeProc) score += 50;
                    else if (preferTerminal && isTermProc) score += 50;
                    else if (pref == "auto")
                    {
                        if (isVsCodeProc && isVsCodeEntry) score += 25;
                        else if (isClaudeProc && (isDesktopEntry || wTitle.Contains("Claude", StringComparison.OrdinalIgnoreCase))) score += 25;
                        else if (isTermProc && isCliEntry) score += 25;
                    }
                }

                if (isClaudeProc && (preferDesktop || (pref == "auto" && !preferVsCode)))
                {
                    if (wTitle.Contains("Claude", StringComparison.OrdinalIgnoreCase))
                        score += 25;
                }
            }

            if (score > bestScore)
            {
                bestScore = score;
                bestHwnd = hWnd;
                bestProcName = procName;
            }
            return true;
        }, IntPtr.Zero);

        // 1. VS Code 딥링크 호출 (VS Code가 우선이거나 자동 감지에서 VS Code 세션인 경우)
        if (preferVsCode && Guid.TryParse(id, out _))
        {
            try
            {
                Process.Start(new ProcessStartInfo($"vscode://anthropic.claude-code/open?session={id}") { UseShellExecute = true });
            }
            catch { }
        }
        // 2. Claude 데스크톱 프로토콜 호출 (Claude 데스크톱이 우선이거나 자동 감지에서 데스크톱 세션인 경우)
        else if (preferDesktop || (!isExternalAi && pref == "auto" && bestProcName.Equals("Claude", StringComparison.OrdinalIgnoreCase)))
        {
            try
            {
                Process.Start(new ProcessStartInfo("claude://") { UseShellExecute = true });
            }
            catch { }
        }

        if (bestHwnd != IntPtr.Zero && bestScore >= 20)
        {
            if (IsIconic(bestHwnd)) ShowWindow(bestHwnd, 9);   // SW_RESTORE
            SetForegroundWindow(bestHwnd);
        }
        else if (isExternalAi)
        {
            string aiName = isDeepSeek ? "DeepSeek / Local AI" : isAntigravity ? "Antigravity" : isChatGpt ? "ChatGPT" : isCursor ? "Cursor" : isWindsurf ? "Windsurf" : (entry ?? "외부 AI");
            var toastMsg = JsonSerializer.Serialize(new
            {
                type = "toast",
                msg = L.T($"실행 중인 {aiName} 작업창을 찾을 수 없습니다.", $"No running {aiName} window found."),
                icon = isDeepSeek ? "🐬" : "✨",
                duration = 3500
            });
            Post(toastMsg);
        }
        else if (!preferVsCode && !string.IsNullOrWhiteSpace(cwd) && Directory.Exists(cwd))
        {
            // 일치하는 터미널·IDE 창이 하나도 없으면 작업 폴더를 열어 준다
            try { Process.Start(new ProcessStartInfo("explorer.exe", $"\"{cwd}\"") { UseShellExecute = true }); }
            catch { }
        }
    }

    /// <summary>세션의 실행 중인 명령을 긴급 중단한다. 훅 플래그 설정 및 실행 중인 도구 프로세스 트리를 즉시 강제 종료한다.</summary>
    private void StopSession(string? id)
    {
        if (string.IsNullOrEmpty(id)) return;
        _remote.RequestStop(id, idle: SnapshotValue(id, "act") is null or "idle" or "sleeping" or "away" or "failed");
        ApprovalProbe.TerminateToolProcesses(id, SnapshotValue(id, "cwd"));
    }

    private static bool IsJsonObject(string text)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            return doc.RootElement.ValueKind == JsonValueKind.Object;
        }
        catch (JsonException) { return false; }
    }

    /// <summary>
    /// Claude Code 연결·해제(설정 → 🖥️ 일반, 상단 🔕 버튼, 처음 실행할 때 한 번). Claude Code 전역 설정에 훅을 넣거나 빼는 일이라 반드시 확인을 받는다.
    /// 연결은 한 번에 전부: 상태 알림(승인·질문·세션 종료)과 휴대폰 지시·승인. 예전에 상태 알림만 넣어 둔 것이면 다시 연결해 나머지를 채운다.
    /// </summary>
    private void ToggleHooks(bool firstRun = false)
    {
        var path = HookSetup.SettingsPath;
        bool connected = HookSetup.IsInstalled() && HookSetup.IsRemoteInstalled();
        var question = L.En
            ? connected
                ? $"Disconnect from Claude Code?\r\n\r\nOnly the lines Claude Office added to the Claude Code settings are removed; nothing else changes.\r\n{path}\r\n\r\n" +
                  "Afterwards, whether Claude is waiting is only guessed, and the phone can't send instructions or approve."
                : (firstRun ? "Welcome! " : "") + "Connect Claude Office to Claude Code? (recommended)\r\n\r\n" +
                  "Once connected:\r\n" +
                  "  · an employee raises a hand the moment Claude waits for an approval or asks a question\r\n" +
                  "  · closing a session shows the employee going home right away\r\n" +
                  "  · with the phone connected, you can send instructions and approve from the phone while you're away\r\n\r\n" +
                  $"A few lines are added to the Claude Code settings (the original is kept as settings.json.claudeoffice.bak):\r\n{path}\r\n" +
                  "They only talk to this app on this PC and do nothing while the app is closed. Disconnect any time in ⚙️ → 🖥️ General.\r\n\r\n" +
                  "Keep your phone QR to yourself — whoever has it can give Claude on this PC work while you're away."
            : connected
                ? $"Claude Code 연결을 끊을까요?\r\n\r\nClaude Code 설정에서 Claude Office 가 넣은 줄만 빼고 다른 설정은 그대로 둡니다.\r\n{path}\r\n\r\n" +
                  "끊으면 승인을 기다리는지는 짐작으로만 보이고, 휴대폰에서 지시·승인을 할 수 없어요."
                : (firstRun ? "처음 오셨네요! " : "") + "Claude Code와 연결할까요? (권장)\r\n\r\n" +
                  "연결하면\r\n" +
                  "  · Claude가 승인을 기다리거나 질문하면 직원이 바로 손을 들고\r\n" +
                  "  · 세션을 닫으면 바로 퇴근으로 보이고\r\n" +
                  "  · 휴대폰을 연결해 두면, 자리를 비운 동안 휴대폰에서 지시·승인도 할 수 있어요\r\n\r\n" +
                  $"Claude Code 설정 파일에 몇 줄을 넣습니다(원래 파일은 settings.json.claudeoffice.bak 으로 남겨요):\r\n{path}\r\n" +
                  "이 PC 안에서 이 프로그램과만 주고받고, 프로그램이 꺼져 있으면 아무 일도 하지 않아요. ⚙️ → 🖥️ 일반에서 언제든 끊을 수 있어요.\r\n\r\n" +
                  "휴대폰 QR은 남에게 보여 주지 마세요 — 가진 사람은 자리를 비운 동안 이 PC의 Claude에게 일을 시킬 수 있어요.";
        var title = L.T("Claude Office — Claude Code 연결", "Claude Office — Claude Code connection");
        var answer = MessageBox.Show(this, question, title, firstRun ? MessageBoxButton.YesNo : MessageBoxButton.OKCancel, MessageBoxImage.Question);
        if (answer is not (MessageBoxResult.OK or MessageBoxResult.Yes))
            return;

        try
        {
            if (connected)
            {
                App.Settings.HooksDisabledByUser = true;
                TrySaveSettings();
                _remote.SetAway(false, "hooks-off");
                HookSetup.Uninstall();   // 상태 알림·휴대폰 지시 모두
                _remote.ReleaseListeners();   // 기다리던 지시 대기 훅도 끝나게(안 그러면 이 프로그램을 끌 때까지 붙어 있다)
            }
            else
            {
                App.Settings.HooksDisabledByUser = false;
                TrySaveSettings();
                HookSetup.InstallRemote();   // 상태 알림이 없으면 그것부터 넣고 휴대폰 지시·승인까지
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidDataException)
        {
            MessageBox.Show(this, L.T($"Claude Code 설정 파일을 고치지 못했습니다. 파일은 그대로입니다.\r\n\r\n{ex.Message}",
                                      $"Couldn't edit the Claude Code settings file. It is unchanged.\r\n\r\n{ex.Message}"),
                title, MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        _watcher.RefreshHookStatus();
        OnRemoteChanged();
    }

    /// <summary>
    /// 화면 파일 위치. 개발 중(Debug)에는 소스 폴더의 wwwroot를 직접 써서, 고친 뒤 F5만 누르면 바로 보이게 한다.
    /// </summary>
    private static string FindWebRoot()
    {
        var baseDir = AppContext.BaseDirectory;
#if DEBUG
        var dir = new DirectoryInfo(baseDir);
        for (int i = 0; i < 6 && dir != null; i++, dir = dir.Parent)
        {
            if (File.Exists(Path.Combine(dir.FullName, "ClaudeOffice.csproj"))
                && File.Exists(Path.Combine(dir.FullName, "wwwroot", "index.html")))
                return Path.Combine(dir.FullName, "wwwroot");
        }
#endif
        return Path.Combine(baseDir, "wwwroot");
    }

    private Mcp.McpGuideWindow? _mcpGuideWindow;

    private static string GetPlatformDisplayName(string id, string fallbackName) => id.ToLowerInvariant() switch
    {
        "antigravity" => "Antigravity",
        "gemini" => "Gemini",
        "chatgpt" => "ChatGPT",
        "cursor" => "Cursor",
        "windsurf" => "Windsurf",
        "deepseek" => "DeepSeek",
        _ => fallbackName.Split(' ')[0]
    };

    private void EnsureConfiguredAiPlatformsClockedIn()
    {
        try
        {
            var platforms = Mcp.AiPlatformManager.ScanAll();
            foreach (var p in platforms)
            {
                if (p.IsConfigured && p.Id != "claude-desktop")
                {
                    var shortName = GetPlatformDisplayName(p.Id, p.Name);
                    _hooks.SeatAi(p.Id, shortName);
                }
            }
        }
        catch { }
    }

    private void SendAiPlatforms(bool silent = false)
    {
        var list = Mcp.AiPlatformManager.ScanAll();
        var snippet = Mcp.AiPlatformManager.GetMcpServerJsonSnippet();
        var opts = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
        Post(JsonSerializer.Serialize(new { type = "ai-platforms", platforms = list, snippet, silent }, opts));
    }

    public void ShowMcpGuideWindow()
    {
        Dispatcher.Invoke(() =>
        {
            if (_mcpGuideWindow != null && _mcpGuideWindow.IsLoaded)
            {
                if (_mcpGuideWindow.WindowState == WindowState.Minimized)
                    _mcpGuideWindow.WindowState = WindowState.Normal;
                _mcpGuideWindow.Activate();
                return;
            }
            var owner = IsVisible ? this : null;
            _mcpGuideWindow = new Mcp.McpGuideWindow(owner);
            _mcpGuideWindow.Closed += (_, _) =>
            {
                _mcpGuideWindow = null;
                SendAiPlatforms(silent: true);
            };
            _mcpGuideWindow.Show();
        });
    }

    public void ShowMcpDialog() => ShowMcpGuideWindow();
    private void UninstallMcpFromSettings()
    {
        var res = MessageBox.Show(this,
            L.T("Claude 데스크톱 앱에서 Pixel Office MCP 연동 설정을 삭제(해제)하시겠습니까?\n\n※ 삭제 후 Claude 데스크톱 앱을 완전히 종료 후 다시 시작하시면 도구 연결이 해제됩니다.",
                "Do you want to remove the Pixel Office MCP integration from Claude Desktop?\n\n※ Restart Claude Desktop completely to apply changes."),
            L.T("MCP 연동 해제", "Remove MCP Integration"),
            MessageBoxButton.YesNo, MessageBoxImage.Question);

        if (res != MessageBoxResult.Yes) return;

        bool ok = Mcp.McpSetup.Uninstall();
        SendAiPlatforms(silent: true);
        if (ok)
        {
            MessageBox.Show(this,
                L.T("MCP 연동 설정이 성공적으로 삭제되었습니다!\n\n[중요 뒷정리 안내]\n1. Claude 프로젝트 화면 우측의 [지침] [편집]을 눌러 연동 문구도 함께 삭제해 주세요.\n2. Claude 데스크톱 앱을 트레이 아이콘 우클릭 -> Quit으로 완전히 껐다 켜주세요.",
                    "MCP configuration removed successfully!\n\n[Important Cleanup Steps]\n1. Please also remove the prompt text from your Claude Project [Instructions].\n2. Quit Claude Desktop completely from tray and restart it."),
                L.T("MCP 연동 해제", "Remove MCP Integration"),
                MessageBoxButton.OK, MessageBoxImage.Information);
        }
        else
        {
            MessageBox.Show(this,
                L.T("삭제할 MCP 설정이 없거나 이미 삭제되어 있습니다.\n\n※ Claude 프로젝트의 [지침]에 넣으셨던 연동 문구도 [편집]을 눌러 함께 삭제해 주세요.",
                    "No MCP configuration found or already removed.\n\n※ Please also clear the prompt text from your Claude Project Instructions."),
                L.T("MCP 연동 해제", "Remove MCP Integration"),
                MessageBoxButton.OK, MessageBoxImage.Information);
        }
    }
}
