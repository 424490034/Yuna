using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using DeepSeek.Cua.Protocol;
using global::Windows.Graphics.Capture;
using global::Windows.Graphics.DirectX;
using global::Windows.Graphics.DirectX.Direct3D11;
using global::Windows.Graphics.Imaging;
using global::Windows.Storage.Streams;
using System.Runtime.InteropServices.WindowsRuntime;

namespace DeepSeek.Cua.Windows;

internal sealed class WindowCapture
{
    private sealed record CapturedImage(byte[] Png, int Width, int Height, string Backend, bool Blank);

    internal static bool IsSupported => GraphicsCaptureSession.IsSupported();

    internal async Task<object> Capture(AppState app, WindowState window, RequestContext context)
    {
        var geometry = window.Geometry(app, context);
        if (Win32.IsIconic(window.Handle))
            throw new NativeFailure("WINDOW_MINIMIZED", "Cannot capture a minimized window");
        var width = geometry.Pixels.Width;
        var height = geometry.Pixels.Height;
        if (width <= 0 || height <= 0) throw new NativeFailure("WINDOW_CHANGED", "The window has no usable capture size");
        var failures = new List<string>();
        // GDI runs first: it answers quickly and does not require the DWM frame that hangs or rejects some Java/SWT
        // windows. WGC remains the last backend so a background/occluded window still has a capture path.
        var totalBudget = Math.Max(300, context.Config.ScreenshotTimeoutMs - 500);
        var gdiBudget = Math.Max(150, Math.Min(1_500, totalBudget / 2));
        var wgcBudget = Math.Max(150, Math.Min(2_500, totalBudget - gdiBudget));
        CapturedImage? fallback = null;

        // Screen pixels are fresh but include whatever is on top. Use them only when sample points show the target
        // window unobscured; occluded or background windows continue through the window-scoped backends.
        if (IsOnTopOfDesktop(window.Handle, geometry.Pixels, context))
        {
            var screen = await TryCaptureAsync("screen",
                () => CaptureFromScreen(geometry.Pixels, context), gdiBudget, context, failures);
            if (screen is { Blank: false }) return Finish(app, window, geometry, screen, context);
            fallback ??= screen;
        }
        else failures.Add("screen: skipped because the window is not fully visible above other windows");

        var printed = await TryCaptureAsync("PrintWindow",
            () => CaptureWithPrintWindow(window.Handle, width, height, context), gdiBudget, context, failures);
        if (printed is { Blank: false }) fallback ??= printed;

        if (context.Config.ScreenshotTimeoutMs > 0)
        {
            var wgc = await TryCaptureAsync("WindowsGraphicsCapture",
                () => CaptureWithWgc(window.Handle, context).GetAwaiter().GetResult(), wgcBudget, context, failures);
            if (wgc is { Blank: false }) return Finish(app, window, geometry, wgc, context);
            fallback ??= wgc;
        }
        if (fallback is not null) return Finish(app, window, geometry, fallback, context);
        throw new NativeFailure("SCREENSHOT_UNAVAILABLE",
            $"No usable capture backend returned pixels for this window. {string.Join("; ", failures)}. Read fresh state or try another visible window.");
    }

    private static async Task<CapturedImage?> TryCaptureAsync(string name, Func<CapturedImage?> capture, int budgetMs,
        RequestContext context, List<string> failures)
    {
        context.Check();
        var operation = Task.Run(capture);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(context.Cancellation);
        var completed = await Task.WhenAny(operation, Task.Delay(budgetMs, timeout.Token));
        timeout.Cancel();
        context.Cancellation.ThrowIfCancellationRequested();
        if (completed != operation)
        {
            failures.Add($"{name}: timed out after {budgetMs}ms");
            _ = operation.ContinueWith(task => { _ = task.Exception; }, CancellationToken.None,
                TaskContinuationOptions.OnlyOnFaulted | TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
            return null;
        }
        try { return await operation; }
        catch (NativeFailure error) when (error.Code == "NATIVE_RESPONSE_LIMIT") { throw; }
        catch (Exception error)
        {
            context.Cancellation.ThrowIfCancellationRequested();
            failures.Add($"{name}: {error.GetType().Name} (0x{error.HResult:X8}) {error.Message}");
            return null;
        }
    }

    private static CapturedImage? CaptureWithPrintWindow(nint hwnd, int width, int height, RequestContext context)
    {
        if ((long)width * height > 100_000_000) throw new InvalidOperationException("Window dimensions exceed the capture limit");
        CapturedImage? blank = null;
        foreach (var flag in new[] { 2u, 0u })
        {
            context.Check();
            using var bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            bool returned;
            using (var graphics = Graphics.FromImage(bitmap))
            {
                var dc = graphics.GetHdc();
                try { returned = PrintWindow(hwnd, dc, flag); }
                finally { graphics.ReleaseHdc(dc); }
            }
            if (!returned) continue;
            var capture = EncodeBitmap(bitmap, "PrintWindow", context);
            if (!capture.Blank) return capture;
            blank ??= capture;
        }
        return blank;
    }

    private static CapturedImage CaptureFromScreen(Win32.Rect bounds, RequestContext context)
    {
        context.Check();
        var screenLeft = Win32.GetSystemMetrics(Win32.SM_XVIRTUALSCREEN);
        var screenTop = Win32.GetSystemMetrics(Win32.SM_YVIRTUALSCREEN);
        var screenWidth = Win32.GetSystemMetrics(Win32.SM_CXVIRTUALSCREEN);
        var screenHeight = Win32.GetSystemMetrics(Win32.SM_CYVIRTUALSCREEN);
        var left = Math.Max(bounds.Left, screenLeft);
        var top = Math.Max(bounds.Top, screenTop);
        var right = Math.Min(bounds.Right, screenLeft + screenWidth);
        var bottom = Math.Min(bounds.Bottom, screenTop + screenHeight);
        if (right <= left || bottom <= top)
            throw new InvalidOperationException("The window is outside the virtual desktop");
        using var bitmap = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format32bppArgb);
        using (var graphics = Graphics.FromImage(bitmap))
            graphics.CopyFromScreen(left, top, left - bounds.Left, top - bounds.Top,
                new Size(right - left, bottom - top), CopyPixelOperation.SourceCopy);
        return EncodeBitmap(bitmap, "screen", context);
    }

    private static bool HasVisiblePixels(Bitmap bitmap)
    {
        // Sampling keeps the check cheap for large windows. A fully transparent/black image is what an unsupported
        // Java/SWT PrintWindow typically produces; a legitimate dark window usually still has chrome/text pixels.
        var stepX = Math.Max(1, bitmap.Width / 64);
        var stepY = Math.Max(1, bitmap.Height / 64);
        for (var y = 0; y < bitmap.Height; y += stepY)
            for (var x = 0; x < bitmap.Width; x += stepX)
            {
                var pixel = bitmap.GetPixel(x, y);
                if (pixel.A != 0 && (pixel.R | pixel.G | pixel.B) != 0) return true;
            }
        return false;
    }

    private static CapturedImage EncodeBitmap(Bitmap bitmap, string backend, RequestContext context)
    {
        context.Check();
        var blank = !HasVisiblePixels(bitmap);
        using var stream = new MemoryStream();
        bitmap.Save(stream, ImageFormat.Png);
        return new CapturedImage(stream.ToArray(), bitmap.Width, bitmap.Height, backend, blank);
    }

    private static async Task<CapturedImage> CaptureWithWgc(nint hwnd, RequestContext context)
    {
        var capture = await CaptureBitmap(hwnd, context);
        using var bitmap = capture.Bitmap;
        using var stream = new InMemoryRandomAccessStream();
        var encoder = await BitmapEncoder.CreateAsync(BitmapEncoder.PngEncoderId, stream);
        context.Check();
        encoder.SetSoftwareBitmap(bitmap);
        encoder.BitmapTransform.Bounds = capture.Bounds;
        await encoder.FlushAsync();
        context.Check();
        var bytes = new byte[checked((int)stream.Size)];
        using (var reader = new DataReader(stream.GetInputStreamAt(0)))
        {
            if (await reader.LoadAsync((uint)bytes.Length) != (uint)bytes.Length)
                throw new NativeFailure("NATIVE_OPERATION", "The encoded screenshot could not be read completely");
            reader.ReadBytes(bytes);
        }
        return new CapturedImage(bytes, (int)capture.Bounds.Width, (int)capture.Bounds.Height, "WindowsGraphicsCapture", false);
    }

    private static bool IsOnTopOfDesktop(nint hwnd, Win32.Rect bounds, RequestContext context)
    {
        context.Check();
        if (!WindowState.IsOnScreen(hwnd)) return false;
        var screenLeft = Win32.GetSystemMetrics(Win32.SM_XVIRTUALSCREEN);
        var screenTop = Win32.GetSystemMetrics(Win32.SM_YVIRTUALSCREEN);
        var screenRight = screenLeft + Win32.GetSystemMetrics(Win32.SM_CXVIRTUALSCREEN);
        var screenBottom = screenTop + Win32.GetSystemMetrics(Win32.SM_CYVIRTUALSCREEN);
        var inside = 0;
        foreach (var (x, y) in new[] { (0.5, 0.5), (0.25, 0.25), (0.75, 0.75), (0.25, 0.75), (0.75, 0.25) })
        {
            var point = new Win32.Point
            {
                X = bounds.Left + (int)Math.Round(bounds.Width * x),
                Y = bounds.Top + (int)Math.Round(bounds.Height * y),
            };
            if (point.X < screenLeft || point.Y < screenTop || point.X >= screenRight || point.Y >= screenBottom) continue;
            inside++;
            var hit = Win32.WindowFromPoint(point);
            if (hit == 0 || Win32.GetAncestor(hit, Win32.GA_ROOT) != hwnd) return false;
        }
        return inside > 0;
    }

    private static object Finish(AppState app, WindowState window, WindowGeometry geometry, CapturedImage image, RequestContext context)
    {
        if (4 * ((ulong)(image.Png.LongLength + 2) / 3) > (ulong)context.Config.MaxResponseBytes)
            throw new NativeFailure("NATIVE_RESPONSE_LIMIT", "The screenshot exceeds the configured response byte limit");
        DesktopSession.RequireInteractive();
        var current = window.Geometry(app, context);
        if (current.Pixels.Width != geometry.Pixels.Width || current.Pixels.Height != geometry.Pixels.Height || current.Dpi != geometry.Dpi)
            throw new NativeFailure("WINDOW_CHANGED", "The window size or display scale changed during capture; capture the window again");
        window.Observe(current);
        return new
        {
            mimeType = "image/png", data = Convert.ToBase64String(image.Png),
            pixelWidth = image.Width, pixelHeight = image.Height,
            windowId = window.Id.ToString(CultureInfo.InvariantCulture),
            bounds = current.Bounds, coordinateSpace = "window-pixels",
        };
    }

    // The caller owns the CPU bitmap. The frame wait has its own timeout; request cancellation also covers initialization and encoding.
    private static async Task<(SoftwareBitmap Bitmap, BitmapBounds Bounds)> CaptureBitmap(nint hwnd, RequestContext context)
    {
        context.Check();
        if (!IsSupported)
            throw new NativeFailure("UNSUPPORTED", "Windows Graphics Capture is not supported on this system");

        using var device = CreateCaptureDevice();
        var item = CreateItemForWindow(hwnd);
        var size = item.Size;
        if (size.Width <= 0 || size.Height <= 0)
            throw new NativeFailure("WINDOW_CHANGED", "The window has no usable capture size");

        using var pool = Direct3D11CaptureFramePool.CreateFreeThreaded(
            device, DirectXPixelFormat.B8G8R8A8UIntNormalized, 2, size);
        using var session = pool.CreateCaptureSession(item);
        session.IsCursorCaptureEnabled = false;
        context.Check();
        session.StartCapture();

        var timer = Stopwatch.StartNew();
        while (timer.Elapsed.TotalMilliseconds < context.Config.ScreenshotTimeoutMs)
        {
            context.Check();
            // WGC requires the window to be rendering
            if (Win32.IsIconic(hwnd))
                throw new NativeFailure("WINDOW_MINIMIZED", "Cannot capture a minimized window");
            using var frame = pool.TryGetNextFrame();
            if (frame is not null)
            {
                // On Windows 10 the surface can include invisible resize borders. WGC places the content at (0, 0).
                var contentSize = frame.ContentSize;
                if (contentSize.Width <= 0 || contentSize.Height <= 0 || contentSize.Width > size.Width || contentSize.Height > size.Height)
                    throw new NativeFailure("WINDOW_CHANGED",
                        $"Frame content ({contentSize.Width}x{contentSize.Height}) is empty or exceeds the capture surface ({size.Width}x{size.Height}). Capture the window again.");
                var bounds = new BitmapBounds { Width = (uint)contentSize.Width, Height = (uint)contentSize.Height };

                // Keep the frame alive until GPU readback settles, even when the request is cancelled.
                var bitmap = await SoftwareBitmap.CreateCopyFromSurfaceAsync(frame.Surface);
                if (context.Cancellation.IsCancellationRequested)
                {
                    bitmap.Dispose();
                    context.Check();
                }
                return (bitmap, bounds);
            }
            await Task.Delay(context.Config.PollIntervalMs, context.Cancellation).ConfigureAwait(false);
        }
        throw new NativeFailure("SCREENSHOT_TIMEOUT", "No capture frame arrived before the deadline; the window may be minimized, closed, or unavailable for capture");
    }

    private static GraphicsCaptureItem CreateItemForWindow(nint hwnd)
    {
        var initHr = RoInitialize(RO_INIT_MULTITHREADED);
        if (initHr < 0 && initHr != RPC_E_CHANGED_MODE)
            Marshal.ThrowExceptionForHR(initHr);

        nint className = 0;
        nint itemPointer = 0;
        IGraphicsCaptureItemInterop? factory = null;
        try
        {
            className = WindowsRuntimeMarshal.StringToHString("Windows.Graphics.Capture.GraphicsCaptureItem");
            var interopIid = typeof(IGraphicsCaptureItemInterop).GUID;
            Marshal.ThrowExceptionForHR(RoGetActivationFactory(className, in interopIid, out factory));
            var itemIid = new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");
            Marshal.ThrowExceptionForHR(factory.CreateForWindow(hwnd, in itemIid, out itemPointer));
            return (GraphicsCaptureItem)Marshal.GetObjectForIUnknown(itemPointer);
        }
        finally
        {
            if (itemPointer != 0) Marshal.Release(itemPointer);
            if (factory is not null) Marshal.ReleaseComObject(factory);
            if (className != 0) WindowsRuntimeMarshal.FreeHString(className);
            // S_OK and S_FALSE require a matching call on this thread; RPC_E_CHANGED_MODE does not.
            if (initHr >= 0) RoUninitialize();
        }
    }

    private static IDirect3DDevice CreateCaptureDevice()
    {
        nint d3dDevice = 0;
        nint immediateContext = 0;
        nint dxgiDevice = 0;
        nint winrtDevice = 0;
        try
        {
            Marshal.ThrowExceptionForHR(D3D11CreateDevice(
                0, D3D_DRIVER_TYPE_HARDWARE, 0, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                0, 0, D3D11_SDK_VERSION, out d3dDevice, out _, out immediateContext));
            var dxgiDeviceIid = new Guid("54EC77FA-1377-44E6-8C32-88FD5F44C84C");
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(d3dDevice, ref dxgiDeviceIid, out dxgiDevice));
            Marshal.ThrowExceptionForHR(CreateDirect3D11DeviceFromDXGIDevice(dxgiDevice, out winrtDevice));
            return (IDirect3DDevice)Marshal.GetObjectForIUnknown(winrtDevice);
        }
        finally
        {
            // The projection owns its references; release only the raw references returned by the native APIs.
            if (winrtDevice != 0) Marshal.Release(winrtDevice);
            if (dxgiDevice != 0) Marshal.Release(dxgiDevice);
            if (immediateContext != 0) Marshal.Release(immediateContext);
            if (d3dDevice != 0) Marshal.Release(d3dDevice);
        }
    }

    private const uint RO_INIT_MULTITHREADED = 1;
    private const int RPC_E_CHANGED_MODE = unchecked((int)0x80010106);
    private const uint D3D_DRIVER_TYPE_HARDWARE = 1;
    private const uint D3D11_CREATE_DEVICE_BGRA_SUPPORT = 0x20;
    private const uint D3D11_SDK_VERSION = 7;

    [ComImport]
    [Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IGraphicsCaptureItemInterop
    {
        [PreserveSig]
        int CreateForWindow(nint window, in Guid iid, out nint result);

        [PreserveSig]
        int CreateForMonitor(nint monitor, in Guid iid, out nint result);
    }

    [DllImport("combase.dll", ExactSpelling = true)]
    private static extern int RoInitialize(uint initType);

    [DllImport("combase.dll", ExactSpelling = true)]
    private static extern void RoUninitialize();

    [DllImport("combase.dll", ExactSpelling = true)]
    private static extern int RoGetActivationFactory(nint activatableClassId, in Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out IGraphicsCaptureItemInterop factory);

    [DllImport("d3d11.dll", ExactSpelling = true)]
    private static extern int D3D11CreateDevice(nint pAdapter, uint driverType, nint software, uint flags,
        nint pFeatureLevels, uint featureLevels, uint sdkVersion,
        out nint ppDevice, out uint pFeatureLevel, out nint ppImmediateContext);

    [DllImport("d3d11.dll", ExactSpelling = true)]
    private static extern int CreateDirect3D11DeviceFromDXGIDevice(nint dxgiDevice, out nint graphicsDevice);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PrintWindow(nint hwnd, nint hdc, uint flags);
}
