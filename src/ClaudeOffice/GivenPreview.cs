using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using ClaudeOffice.Monitoring;

namespace ClaudeOffice;

/// <summary>직원이 건네준 파일이 아직 있는지 보고, 그림이면 작게 줄여 화면에 준다. 파일을 열거나 실행하지 않는다.</summary>
internal static class GivenPreview
{
    private const int MaxWidth = 640, MaxHeight = 400;            // 화면에서는 절반 크기로 보인다(고해상도 모니터에서도 또렷하게)
    private const long MaxBytes = 20 << 20, MaxPixels = 60_000_000;

    /// <returns>Gone: 이 PC 에 없음. Img: 그림이면 줄인 그림(data URI).</returns>
    public static (bool Gone, string? Img) Of(string path)
    {
        if (SaidLinks.OnDisk(path) is not { } full) return (true, null);
        if (Path.GetExtension(full).ToLowerInvariant() is not (".png" or ".jpg" or ".jpeg" or ".gif" or ".bmp")) return (false, null);
        try
        {
            using var fs = new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            if (fs.Length > MaxBytes) return (false, null);
            // 크기만 먼저 읽는다 — 터무니없이 큰 그림은 펼치지 않는다
            var frame = BitmapDecoder.Create(fs, BitmapCreateOptions.DelayCreation, BitmapCacheOption.None).Frames[0];
            if ((long)frame.PixelWidth * frame.PixelHeight > MaxPixels) return (false, null);
            double k = Math.Min(1, Math.Min(MaxWidth / (double)frame.PixelWidth, MaxHeight / (double)frame.PixelHeight));
            var png = new PngBitmapEncoder();
            png.Frames.Add(BitmapFrame.Create(k < 1 ? new TransformedBitmap(frame, new ScaleTransform(k, k)) : frame));
            using var ms = new MemoryStream();
            png.Save(ms);
            return (false, "data:image/png;base64," + Convert.ToBase64String(ms.GetBuffer(), 0, (int)ms.Length));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException or FormatException or ArgumentException
                                       or InvalidOperationException or OverflowException or System.Runtime.InteropServices.COMException) { return (false, null); }   // 깨진 그림은 이름만
    }
}
