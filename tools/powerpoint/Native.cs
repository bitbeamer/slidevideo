using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace SlideVideo {
    public static class PreviewInput {
        private static readonly Queue<string> commands = new Queue<string>();
        public static void Start() {
            var reader = new Thread(delegate() {
                string line;
                while ((line = Console.ReadLine()) != null) { lock (commands) commands.Enqueue(line); }
            });
            reader.IsBackground = true;
            reader.Start();
        }
        public static string Next() { lock (commands) return commands.Count == 0 ? null : commands.Dequeue(); }
    }
    public sealed class AudienceRect {
        public int left, top, width, height, client_width, client_height;
        public uint dpi;
    }

    public sealed class ContentRect {
        public int x, y, width, height;
    }

    public static class Native {
        private delegate bool EnumProc(IntPtr window, IntPtr parameter);
        [StructLayout(LayoutKind.Sequential)] private struct Rect { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)] private struct Point { public int X, Y; }
        [StructLayout(LayoutKind.Sequential)] private struct MonitorInfo { public int cbSize; public Rect rcMonitor; public Rect rcWork; public uint dwFlags; }
        [DllImport("user32.dll")] private static extern bool ClientToScreen(IntPtr window, ref Point point);
        [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback, IntPtr parameter);
        [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr window, EnumProc callback, IntPtr parameter);
        [DllImport("user32.dll")] private static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
        [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] private static extern bool GetClientRect(IntPtr window, out Rect rectangle);
        [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out Rect rectangle);
        [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
        [DllImport("user32.dll")] private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
        [DllImport("user32.dll", EntryPoint = "GetWindowLong")] private static extern int GetWindowLong32(IntPtr window, int index);
        [DllImport("user32.dll", EntryPoint = "SetWindowLong")] private static extern int SetWindowLong32(IntPtr window, int index, int newLong);
        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtr")] private static extern IntPtr GetWindowLongPtr64(IntPtr window, int index);
        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtr")] private static extern IntPtr SetWindowLongPtr64(IntPtr window, int index, IntPtr newLong);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder text, int length);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder text, int length);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
        [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
        [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")] private static extern IntPtr GetDC(IntPtr window);
        [DllImport("user32.dll")] private static extern int ReleaseDC(IntPtr window, IntPtr dc);
        [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
        [DllImport("user32.dll")] private static extern uint GetDpiForWindow(IntPtr window);
        [DllImport("user32.dll")] private static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
        [DllImport("user32.dll")] private static extern bool CloseDesktop(IntPtr desktop);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern bool GetUserObjectInformation(IntPtr handle, int index, StringBuilder name, int length, out int needed);
        [DllImport("gdi32.dll")] private static extern bool BitBlt(IntPtr destination, int x, int y, int width, int height, IntPtr source, int sourceX, int sourceY, uint operation);
        [DllImport("dwmapi.dll")] private static extern int DwmFlush();

        public static bool HasInteractiveDesktop() {
            if (!Environment.UserInteractive || Process.GetCurrentProcess().SessionId == 0) return false;
            var desktop = OpenInputDesktop(0, false, 1);
            if (desktop == IntPtr.Zero) return false;
            try {
                var name = new StringBuilder(256);
                int needed;
                return GetUserObjectInformation(desktop, 2, name, name.Capacity * sizeof(char), out needed) &&
                    name.ToString().Equals("Default", StringComparison.OrdinalIgnoreCase);
            } finally { CloseDesktop(desktop); }
        }

        public static int WindowProcess(long handle) {
            uint process;
            if (GetWindowThreadProcessId(new IntPtr(handle), out process) == 0) throw new InvalidOperationException("Cannot identify the native PowerPoint process.");
            return checked((int)process);
        }

        public static long FindShow(int process, string name, long editor) {
            var found = new List<long>();
            EnumWindows(delegate(IntPtr window, IntPtr parameter) {
                uint owner;
                GetWindowThreadProcessId(window, out owner);
                if (owner != process || !IsWindowVisible(window) || window.ToInt64() == editor) return true;
                var title = new StringBuilder(2048);
                var type = new StringBuilder(256);
                GetWindowText(window, title, title.Capacity);
                GetClassName(window, type, type.Capacity);
                if (type.ToString() == "PPTFrameClass" && title.ToString().IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0) found.Add(window.ToInt64());
                return true;
            }, IntPtr.Zero);
            if (found.Count > 1) throw new InvalidOperationException("More than one audience window matches the private presentation.");
            return found.Count == 1 ? found[0] : 0;
        }

        public static string Describe(long handle) {
            var title = new StringBuilder(2048);
            var type = new StringBuilder(256);
            GetWindowText(new IntPtr(handle), title, title.Capacity);
            GetClassName(new IntPtr(handle), type, type.Capacity);
            return type.ToString() + " | " + title.ToString();
        }

        private static long GetWindowStyle(IntPtr window) {
            return IntPtr.Size == 8 ? GetWindowLongPtr64(window, -16).ToInt64() : (long)GetWindowLong32(window, -16);
        }

        private static void SetWindowStyle(IntPtr window, long style) {
            if (IntPtr.Size == 8) SetWindowLongPtr64(window, -16, new IntPtr(style));
            else SetWindowLong32(window, -16, unchecked((int)style));
        }

        public static string PlaceForAudience(long handle, int outputWidth, int outputHeight, double deckAspect, bool topmost, bool allowBorderless) {
            var window = new IntPtr(handle);
            var monitor = MonitorFromWindow(window, 2);
            var info = new MonitorInfo();
            info.cbSize = Marshal.SizeOf(typeof(MonitorInfo));
            int workLeft = 0, workTop = 0, workWidth = 1600, workHeight = 900;
            int monLeft = 0, monTop = 0, monWidth = 1600, monHeight = 900;
            if (monitor != IntPtr.Zero && GetMonitorInfo(monitor, ref info)) {
                workLeft = info.rcWork.Left;
                workTop = info.rcWork.Top;
                workWidth = Math.Max(320, info.rcWork.Right - info.rcWork.Left);
                workHeight = Math.Max(180, info.rcWork.Bottom - info.rcWork.Top);
                monLeft = info.rcMonitor.Left;
                monTop = info.rcMonitor.Top;
                monWidth = Math.Max(320, info.rcMonitor.Right - info.rcMonitor.Left);
                monHeight = Math.Max(180, info.rcMonitor.Bottom - info.rcMonitor.Top);
            }

            double minScale = Math.Max(320.0 / deckAspect, 180.0);
            double contentScale = Math.Max(minScale, Math.Min((double)outputWidth / deckAspect, (double)outputHeight));
            int targetContentWidth = (int)Math.Round(deckAspect * contentScale, MidpointRounding.AwayFromZero);
            int targetContentHeight = (int)Math.Round(contentScale, MidpointRounding.AwayFromZero);

            int chromeWidth = 0, chromeHeight = 0;
            Rect outerRect, clientRect;
            if (GetWindowRect(window, out outerRect) && GetClientRect(window, out clientRect)) {
                chromeWidth = Math.Max(0, (outerRect.Right - outerRect.Left) - clientRect.Right);
                chromeHeight = Math.Max(0, (outerRect.Bottom - outerRect.Top) - clientRect.Bottom);
            }

            IntPtr insertAfter = topmost ? new IntPtr(-1) : new IntPtr(-2);
            uint baseFlags = topmost ? 0x0040u : 0x0050u;

            int desiredOuterWidth = targetContentWidth + chromeWidth;
            int desiredOuterHeight = targetContentHeight + chromeHeight;
            if (desiredOuterWidth <= workWidth && desiredOuterHeight <= workHeight) {
                if (!SetWindowPos(window, insertAfter, workLeft, workTop, desiredOuterWidth, desiredOuterHeight, baseFlags)) throw new InvalidOperationException("Cannot position the audience window.");
                if (topmost) SetForegroundWindow(window);
                DwmFlush();
                return "windowed";
            }

            if (allowBorderless) {
                long style = GetWindowStyle(window);
                SetWindowStyle(window, style & ~0x00CF0000L);
                double monScale = Math.Min((double)monWidth / targetContentWidth, (double)monHeight / targetContentHeight);
                int borderlessWidth = monScale >= 1.0 ? targetContentWidth : (int)Math.Round(targetContentWidth * monScale, MidpointRounding.AwayFromZero);
                int borderlessHeight = monScale >= 1.0 ? targetContentHeight : (int)Math.Round(targetContentHeight * monScale, MidpointRounding.AwayFromZero);
                if (!SetWindowPos(window, insertAfter, monLeft, monTop, borderlessWidth, borderlessHeight, baseFlags | 0x0020u)) throw new InvalidOperationException("Cannot position the borderless audience window.");
                if (topmost) SetForegroundWindow(window);
                DwmFlush();
                return "borderless";
            }

            int availContentWidth = Math.Max(1, workWidth - chromeWidth);
            int availContentHeight = Math.Max(1, workHeight - chromeHeight);
            double fitScale = Math.Min((double)availContentWidth / targetContentWidth, (double)availContentHeight / targetContentHeight);
            int fitOuterWidth = Math.Min(workWidth, (int)Math.Round(targetContentWidth * fitScale, MidpointRounding.AwayFromZero) + chromeWidth);
            int fitOuterHeight = Math.Min(workHeight, (int)Math.Round(targetContentHeight * fitScale, MidpointRounding.AwayFromZero) + chromeHeight);
            if (!SetWindowPos(window, insertAfter, workLeft, workTop, fitOuterWidth, fitOuterHeight, baseFlags)) throw new InvalidOperationException("Cannot position the fitted audience window.");
            if (topmost) SetForegroundWindow(window);
            DwmFlush();
            return "windowed";
        }

        public static void Place(long handle, int width, int height) {
            var window = new IntPtr(handle);
            if (!SetWindowPos(window, new IntPtr(-1), 0, 0, width, height, 0x40)) throw new InvalidOperationException("Cannot position the audience window.");
            SetForegroundWindow(window);
            DwmFlush();
        }

        public static void PlacePreview(long handle, int width, int height) {
            if (!SetWindowPos(new IntPtr(handle), new IntPtr(-2), 0, 0, width, height, 0x50)) throw new InvalidOperationException("Cannot position the native preview window.");
            DwmFlush();
        }

        public static AudienceRect PreviewContent(long handle, double aspect) {
            AudienceRect content = null;
            var parent = new IntPtr(handle);
            Rect client;
            if (!GetClientRect(parent, out client)) throw new InvalidOperationException("Cannot measure the native preview window.");
            var parentOrigin = new Point();
            if (!ClientToScreen(parent, ref parentOrigin)) throw new InvalidOperationException("Cannot locate the native preview window.");
            EnumChildWindows(parent, delegate(IntPtr child, IntPtr unused) {
                var type = new StringBuilder(256);
                GetClassName(child, type, type.Capacity);
                Rect rect;
                if (!IsWindowVisible(child) || !type.ToString().Equals("screenClass", StringComparison.OrdinalIgnoreCase) || !GetClientRect(child, out rect) || rect.Right < 320 || rect.Bottom < 180 || Math.Abs((double)rect.Right / rect.Bottom - aspect) > 2.0 / rect.Bottom) return true;
                var origin = new Point();
                if (!ClientToScreen(child, ref origin)) return true;
                int left = origin.X - parentOrigin.X, top = origin.Y - parentOrigin.Y;
                if (left < 0 || top < 0 || left + rect.Right > client.Right || top + rect.Bottom > client.Bottom) return true;
                if (content == null || rect.Right * rect.Bottom > content.width * content.height) content = new AudienceRect { left = left, top = top, width = rect.Right, height = rect.Bottom, client_width = client.Right, client_height = client.Bottom, dpi = GetDpiForWindow(parent) };
                return true;
            }, IntPtr.Zero);
            if (content == null) throw new InvalidOperationException("Cannot identify the native slideshow content without calibration. This PowerPoint window layout is unsupported for preview.");
            return content;
        }

        public static string PreviewJpeg(long handle, AudienceRect rectangle, int width, int height) {
            EnsureGeometry(handle, rectangle);
            using (var image = new Bitmap(rectangle.client_width, rectangle.client_height, PixelFormat.Format24bppRgb)) {
                using (var graphics = Graphics.FromImage(image)) {
                    var dc = graphics.GetHdc();
                    try {
                        if (!PrintWindow(new IntPtr(handle), dc, 3)) throw new InvalidOperationException("PowerPoint did not render the live preview window.");
                    } finally { graphics.ReleaseHdc(dc); }
                }
                var content = OutputContent(rectangle, width, height);
                using (var output = new Bitmap(width, height)) {
                    using (var graphics = Graphics.FromImage(output)) {
                        graphics.Clear(Color.Black);
                        graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                        graphics.DrawImage(image, new Rectangle(content.x, content.y, content.width, content.height), new Rectangle(rectangle.left, rectangle.top, rectangle.width, rectangle.height), GraphicsUnit.Pixel);
                    }
                    using (var stream = new System.IO.MemoryStream()) {
                        output.Save(stream, ImageFormat.Jpeg);
                        return "data:image/jpeg;base64," + Convert.ToBase64String(stream.ToArray());
                    }
                }
            }
        }

        private static Bitmap Capture(long handle, bool desktop = false) {
            var window = new IntPtr(handle);
            Rect rect;
            if (!GetClientRect(window, out rect) || rect.Right <= 0 || rect.Bottom <= 0) throw new InvalidOperationException("The audience window has no visible client pixels.");
            var image = new Bitmap(rect.Right, rect.Bottom, PixelFormat.Format24bppRgb);
            var position = new Point();
            if (desktop && !ClientToScreen(window, ref position)) throw new InvalidOperationException("Cannot locate the audience client on the desktop.");
            var sourceWindow = desktop ? IntPtr.Zero : window;
            var source = GetDC(sourceWindow);
            try {
                using (var graphics = Graphics.FromImage(image)) {
                    var destination = graphics.GetHdc();
                    try {
                        if (!BitBlt(destination, 0, 0, image.Width, image.Height, source, position.X, position.Y, 0x40CC0020)) throw new InvalidOperationException("Cannot capture audience pixels.");
                    } finally { graphics.ReleaseHdc(destination); }
                }
                return image;
            } catch { image.Dispose(); throw; }
            finally { ReleaseDC(sourceWindow, source); }
        }

        private static bool Matches(Color pixel, Color color) {
            return Math.Abs(pixel.R - color.R) < 8 && Math.Abs(pixel.G - color.G) < 8 && Math.Abs(pixel.B - color.B) < 8;
        }

        public static AudienceRect Measure(long handle, string hex, double aspect) {
            using (var image = Capture(handle)) {
                var color = ColorTranslator.FromHtml(hex);
                int middleX = image.Width / 2, middleY = image.Height / 2;
                if (!Matches(image.GetPixel(middleX, middleY), color)) throw new InvalidOperationException("The marker has not painted in the audience window.");
                int left = middleX, right = middleX, top = middleY, bottom = middleY;
                while (left > 0 && Matches(image.GetPixel(left - 1, middleY), color)) left--;
                while (right + 1 < image.Width && Matches(image.GetPixel(right + 1, middleY), color)) right++;
                while (top > 0 && Matches(image.GetPixel(middleX, top - 1), color)) top--;
                while (bottom + 1 < image.Height && Matches(image.GetPixel(middleX, bottom + 1), color)) bottom++;
                int width = right - left + 1, height = bottom - top + 1;
                if (width < 320 || height < 180 || Math.Abs((double)width / height - aspect) > 2.0 / height) throw new InvalidOperationException("The measured audience rectangle does not preserve the deck aspect ratio.");
                for (int y = top + 2; y < bottom; y += Math.Max(1, height / 12))
                    for (int x = left + 2; x < right; x += Math.Max(1, width / 12))
                        if (!Matches(image.GetPixel(x, y), color)) throw new InvalidOperationException("The audience marker is obscured or is not rectangular.");
                return new AudienceRect { left = left, top = top, width = width, height = height, client_width = image.Width, client_height = image.Height, dpi = GetDpiForWindow(new IntPtr(handle)) };
            }
        }

        public static void EnsureGeometry(long handle, AudienceRect rectangle) {
            Rect current;
            var window = new IntPtr(handle);
            if (!IsWindowVisible(window) || !GetClientRect(window, out current) || current.Right != rectangle.client_width || current.Bottom != rectangle.client_height || GetDpiForWindow(window) != rectangle.dpi) throw new InvalidOperationException("The native audience window geometry changed during playback.");
        }

        public static ContentRect OutputContent(AudienceRect rectangle, int width, int height) {
            if (width <= 0 || height <= 0 || rectangle.width <= 0 || rectangle.height <= 0) throw new InvalidOperationException("The native output content rectangle is degenerate.");
            double scale = Math.Min((double)width / rectangle.width, (double)height / rectangle.height);
            int scaledWidth = Math.Min(width, (int)Math.Round(rectangle.width * scale, MidpointRounding.AwayFromZero));
            int scaledHeight = Math.Min(height, (int)Math.Round(rectangle.height * scale, MidpointRounding.AwayFromZero));
            return new ContentRect { x = (width - scaledWidth) / 2, y = (height - scaledHeight) / 2, width = scaledWidth, height = scaledHeight };
        }

        public static bool ColorPresent(long handle, AudienceRect rectangle, string hex) {
            EnsureGeometry(handle, rectangle);
            var color = ColorTranslator.FromHtml(hex);
            using (var image = Capture(handle)) {
                foreach (double y in new double[] { 0.02, 0.5, 0.98 }) {
                    foreach (double x in new double[] { 0.02, 0.5, 0.98 }) {
                        if (!Matches(image.GetPixel(rectangle.left + (int)(rectangle.width * x), rectangle.top + (int)(rectangle.height * y)), color)) return false;
                    }
                }
                return true;
            }
        }

        public static void Save(long handle, AudienceRect rectangle, string file, int width, int height) {
            EnsureGeometry(handle, rectangle);
            using (var image = Capture(handle))
            using (var crop = image.Clone(new Rectangle(rectangle.left, rectangle.top, rectangle.width, rectangle.height), PixelFormat.Format24bppRgb))
            using (var output = new Bitmap(width, height)) {
                using (var graphics = Graphics.FromImage(output)) {
                    graphics.Clear(Color.Black);
                    graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    double scale = Math.Min((double)width / crop.Width, (double)height / crop.Height);
                    int scaledWidth = (int)Math.Round(crop.Width * scale), scaledHeight = (int)Math.Round(crop.Height * scale);
                    graphics.DrawImage(crop, new Rectangle((width - scaledWidth) / 2, (height - scaledHeight) / 2, scaledWidth, scaledHeight));
                }
                output.Save(file, ImageFormat.Png);
            }
        }

        public static void SaveWindow(long handle, string file) {
            using (var image = Capture(handle)) image.Save(file, ImageFormat.Png);
        }

        public static void SaveDesktopWindow(long handle, string file) {
            using (var image = Capture(handle, true)) image.Save(file, ImageFormat.Png);
        }

        public static string Readback(long handle, AudienceRect rectangle) {
            EnsureGeometry(handle, rectangle);
            DwmFlush();
            using (var image = Capture(handle)) {
                var data = image.LockBits(new Rectangle(rectangle.left, rectangle.top, rectangle.width, rectangle.height), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
                try {
                    var pixels = new byte[rectangle.width * rectangle.height * 3];
                    for (int row = 0; row < rectangle.height; row++) Marshal.Copy(IntPtr.Add(data.Scan0, row * data.Stride), pixels, row * rectangle.width * 3, rectangle.width * 3);
                    using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(pixels)).Replace("-", "").ToLowerInvariant();
                } finally { image.UnlockBits(data); }
            }
        }

        public static void StopRecorder(int process, long startTicks, string processName) {
            try {
                using (var recorder = Process.GetProcessById(process)) {
                    if (recorder.StartTime.ToUniversalTime().Ticks != startTicks || !recorder.ProcessName.Equals(processName, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Recorder identity changed. The process was preserved.");
                    recorder.Kill();
                    recorder.WaitForExit(5000);
                }
            } catch (ArgumentException) { }
        }
    }
}
