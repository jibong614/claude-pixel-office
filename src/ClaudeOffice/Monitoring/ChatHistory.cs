using System.IO;
using System.Text;
using System.Text.Json;

namespace ClaudeOffice.Monitoring;

/// <summary>대화방 한 줄. Who: me(PC 지시) · phone(휴대폰 지시) · ai(답변) · work(도구 N번 사용) · note(중단·압축).</summary>
internal sealed record ChatItem(long T, string Who, string Text);

internal sealed record ChatLog(List<ChatItem> Items, bool Cut);

/// <summary>
/// 대화방에 보여 줄 지난 지시와 답변을 기록 파일 끝에서부터 읽는다.
/// 기록 파일은 수백 MB 까지 커지므로 끝부분만 읽는다. 읽기만 하고, 읽은 내용은 PC 화면에만 보낸다(휴대폰 요약에는 넣지 않는다).
/// </summary>
internal static class ChatHistory
{
    internal const int MaxItems = 300;
    internal const long TailBytes = 12L * 1024 * 1024;
    private const int MaxText = 8000;

    public static ChatLog Read(string path, long tailBytes = TailBytes, int maxItems = MaxItems)
    {
        using var fs = Open(path);
        bool cut = fs.Length > tailBytes;
        if (cut) fs.Seek(-tailBytes, SeekOrigin.End);
        using var reader = new StreamReader(fs, Encoding.UTF8);
        if (cut) reader.ReadLine();   // 중간에서 잘린 첫 줄은 버린다
        var items = ReadItems(reader);
        if (items.Count > maxItems)
        {
            items.RemoveRange(0, items.Count - maxItems);
            cut = true;
        }
        return new ChatLog(items, cut);
    }

    /// <summary>pos(찾은 줄이 시작하는 자리) 앞뒤의 대화 몇 개 — 찾은 줄은 Before 개수 번째부터.</summary>
    public static (List<ChatItem> Items, int Before) Around(string path, long pos, int before = 6, int after = 8, int span = 4 * 1024 * 1024)
    {
        using var fs = Open(path);
        pos = Math.Clamp(pos, 0, fs.Length);
        long from = Math.Max(0, pos - span);
        var head = ReadItems(Part(from, pos, dropFirst: from > 0));
        var tail = ReadItems(Part(pos, Math.Min(fs.Length, pos + span * 2L), dropFirst: false));
        if (head.Count > before) head.RemoveRange(0, head.Count - before);
        if (tail.Count > after) tail.RemoveRange(after, tail.Count - after);
        int n = head.Count;
        head.AddRange(tail);
        return (head, n);

        StreamReader Part(long a, long b, bool dropFirst)
        {
            var buf = new byte[b - a];
            fs.Seek(a, SeekOrigin.Begin);
            int len = fs.ReadAtLeast(buf, buf.Length, throwOnEndOfStream: false);
            var r = new StreamReader(new MemoryStream(buf, 0, len), Encoding.UTF8);
            if (dropFirst) r.ReadLine();
            return r;
        }
    }

    internal static FileStream Open(string path) => new(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);

    private static List<ChatItem> ReadItems(StreamReader reader)
    {
        var items = new List<ChatItem>();
        int tools = 0;
        long toolAt = 0;
        while (reader.ReadLine() is { } line)
        {
            if (!line.Contains("\"message\"", StringComparison.Ordinal) && !line.Contains("\"queued_command\"", StringComparison.Ordinal)) continue;   // 이름·상태 줄은 해석하지 않고 넘긴다
            foreach (var it in ParseLine(line))
            {
                if (it.Who == "work") { tools++; toolAt = it.T; continue; }
                FlushTools();
                items.Add(it with { Text = ToolCatalog.ClipMultiline(it.Text, MaxText) });
            }
        }
        FlushTools();
        return items;

        void FlushTools()
        {
            if (tools > 0) items.Add(new ChatItem(toolAt, "work", tools.ToString()));
            tools = 0;
        }
    }

    /// <summary>기록 한 줄에 든 말(비밀 키는 가림)과 도구 사용(work, 글 없음). 쓰는 중인 줄·숨은 줄이면 빈 목록.</summary>
    internal static List<ChatItem> ParseLine(string line)
    {
        var items = new List<ChatItem>();
        try
        {
            using var doc = JsonDocument.Parse(line);
            var r = doc.RootElement;
            if (r.ValueKind != JsonValueKind.Object || ToolCatalog.Bool(r, "isMeta") || ToolCatalog.Bool(r, "isSidechain")) return items;
            var type = ToolCatalog.Str(r, "type");
            long t = TranscriptParser.Time(r) is { } ts ? SnapshotBuilder.Ms(ts) : 0;
            if (TranscriptParser.Between(r) is { } said) Add("user", said, t);
            if (type is not ("user" or "assistant")) return items;
            if (ToolCatalog.Bool(r, "isCompactSummary"))
            {
                items.Add(new ChatItem(t, "note", L.T("대화 압축 후 이어서 진행", "Continuing after compaction")));
                return items;
            }
            if (!r.TryGetProperty("message", out var msg) || msg.ValueKind != JsonValueKind.Object || !msg.TryGetProperty("content", out var content)) return items;

            if (content.ValueKind == JsonValueKind.String) Add(type, content.GetString(), t);
            else if (content.ValueKind == JsonValueKind.Array)
                foreach (var b in content.EnumerateArray())
                    switch (ToolCatalog.Str(b, "type"))
                    {
                        case "text": Add(type, ToolCatalog.Str(b, "text"), t); break;
                        case "tool_use" or "server_tool_use": items.Add(new ChatItem(t, "work", "")); break;
                    }
        }
        catch (JsonException) { }   // 쓰는 중인 마지막 줄
        return items;

        void Add(string type, string? raw, long t)
        {
            if (string.IsNullOrWhiteSpace(raw)) return;
            string who = "ai";
            string? text = raw.Trim();
            if (type == "user")
            {
                if (text.StartsWith("[Request interrupted", StringComparison.Ordinal)) (who, text) = ("note", L.T("작업이 중단됨", "Interrupted"));
                else if (Remote.RemoteHub.ExtractInstruction(raw) is { } fromPhone) (who, text) = ("phone", fromPhone);
                else (who, text) = ("me", TranscriptParser.CleanPromptLines(raw));
            }
            if (text != null) items.Add(new ChatItem(t, who, TranscriptParser.RedactSecrets(text) ?? text));
        }
    }
}
