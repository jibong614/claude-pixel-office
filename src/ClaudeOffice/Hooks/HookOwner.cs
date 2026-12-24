using System.Runtime.InteropServices;

namespace ClaudeOffice.Hooks;

/// <summary>
/// 지시 대기 훅을 띄운 Claude 가 아직 살아 있는지 본다. Claude 가 강제로 끝나면(창을 그냥 닫음·비정상 종료) 대기 훅(bash·curl·pwsh)만
/// 혼자 남아 최대 하루 붙어 있는데, 그 연결에 지시를 건네면 아무도 받지 못하고 사라진다(2026-12-25 실제 Claude 로 확인).
/// 연결한 프로세스에서 부모를 따라 올라가 셸이 아닌 첫 프로세스를 주인으로 본다. 알 수 없으면 살아 있는 것으로 친다(예전과 같게).
/// </summary>
internal static class HookOwner
{
    private static readonly HashSet<string> Shells = new(StringComparer.OrdinalIgnoreCase)
        { "curl.exe", "bash.exe", "sh.exe", "powershell.exe", "pwsh.exe", "cmd.exe" };

    /// <summary>이 PC 안에서 clientPort → serverPort 로 붙은 훅의 주인이 살아 있는지 묻는 함수. 알 수 없으면 null.</summary>
    public static Func<bool>? OfConnection(int clientPort, int serverPort) =>
        PidOfConnection(clientPort, serverPort) is { } pid ? OfProcess(pid) : null;

    internal static Func<bool>? OfProcess(int pid)
    {
        var procs = Processes();
        if (!procs.TryGetValue(pid, out var p)) return null;
        while (Shells.Contains(p.Name))
        {
            // 부모가 없거나, 있어도 자식보다 늦게 태어났으면(번호를 다시 쓴 남남) 주인은 이미 끝난 것
            if (!procs.TryGetValue(p.Parent, out var parent)) return () => false;
            var born = StartedAt(p.Pid);
            var parentBorn = StartedAt(parent.Pid);
            if (born is null || parentBorn is null) return null;
            if (parentBorn > born) return () => false;
            p = parent;
        }
        int owner = p.Pid;
        return StartedAt(owner) is { } started ? () => StartedAt(owner) == started : null;
    }

    /// <summary>프로세스가 시작된 시각. 끝났거나 볼 수 없으면 null.</summary>
    private static long? StartedAt(int pid)
    {
        var h = OpenProcess(ProcessQueryLimitedInformation, false, pid);
        if (h == IntPtr.Zero) return null;
        try
        {
            if (!GetExitCodeProcess(h, out uint code) || code != StillActive) return null;
            return GetProcessTimes(h, out long created, out _, out _, out _) ? created : null;
        }
        finally { CloseHandle(h); }
    }

    private static Dictionary<int, (int Pid, int Parent, string Name)> Processes()
    {
        var all = new Dictionary<int, (int, int, string)>();
        var snap = CreateToolhelp32Snapshot(0x00000002 /* TH32CS_SNAPPROCESS */, 0);
        if (snap == IntPtr.Zero || snap == (IntPtr)(-1)) return all;
        try
        {
            var e = new PROCESSENTRY32 { dwSize = (uint)Marshal.SizeOf<PROCESSENTRY32>() };
            for (bool ok = Process32First(snap, ref e); ok; ok = Process32Next(snap, ref e))
                all[(int)e.th32ProcessID] = ((int)e.th32ProcessID, (int)e.th32ParentProcessID, e.szExeFile);
        }
        finally { CloseHandle(snap); }
        return all;
    }

    private static int? PidOfConnection(int clientPort, int serverPort)
    {
        int size = 0;
        GetExtendedTcpTable(IntPtr.Zero, ref size, false, AfInet, TcpTableOwnerPidConnections, 0);
        for (int attempt = 0; attempt < 4 && size > 0; attempt++)   // 재는 사이 연결이 늘면 모자랄 수 있다
        {
            size += 4096;
            var buf = Marshal.AllocHGlobal(size);
            try
            {
                uint err = GetExtendedTcpTable(buf, ref size, false, AfInet, TcpTableOwnerPidConnections, 0);
                if (err == ErrorInsufficientBuffer) continue;
                if (err != 0) return null;
                int rows = Marshal.ReadInt32(buf);
                for (int i = 0; i < rows; i++)
                {
                    // MIB_TCPROW_OWNER_PID: state, localAddr, localPort, remoteAddr, remotePort, pid (각 4바이트, 포트는 네트워크 순서)
                    int at = 4 + i * 24;
                    if (Port(Marshal.ReadInt32(buf, at + 8)) == clientPort && Port(Marshal.ReadInt32(buf, at + 16)) == serverPort)
                        return Marshal.ReadInt32(buf, at + 20) is > 0 and var pid ? pid : null;
                }
                return null;
            }
            finally { Marshal.FreeHGlobal(buf); }
        }
        return null;
    }

    private static int Port(int raw) => ((raw & 0xFF) << 8) | ((raw >> 8) & 0xFF);

    private const uint ProcessQueryLimitedInformation = 0x1000, StillActive = 259, ErrorInsufficientBuffer = 122;
    private const int AfInet = 2, TcpTableOwnerPidConnections = 4;

    [DllImport("iphlpapi.dll")]
    private static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool order, int af, int tableClass, uint reserved);

    [DllImport("kernel32.dll")]
    private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

    [DllImport("kernel32.dll")]
    private static extern bool GetExitCodeProcess(IntPtr process, out uint code);

    [DllImport("kernel32.dll")]
    private static extern bool GetProcessTimes(IntPtr process, out long creation, out long exit, out long kernel, out long user);

    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll")]
    private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")]
    private static extern bool Process32First(IntPtr snap, ref PROCESSENTRY32 entry);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")]
    private static extern bool Process32Next(IntPtr snap, ref PROCESSENTRY32 entry);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct PROCESSENTRY32
    {
        public uint dwSize;
        public uint cntUsage;
        public uint th32ProcessID;
        public IntPtr th32DefaultHeapID;
        public uint th32ModuleID;
        public uint cntThreads;
        public uint th32ParentProcessID;
        public int pcPriClassBase;
        public uint dwFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
        public string szExeFile;
    }
}
