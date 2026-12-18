using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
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
    internal static bool IsSupported => GraphicsCaptureSession.IsSupported();

    // The caller owns the CPU bitmap. A transient WINDOW_CHANGED (layout animation, transient popup or
    // display-scale change) is retried against fresh geometry so input/capture chains do not fail on a race.
    private const int CaptureAttempts = 3;

    internal async Task<object> Capture(AppState app, WindowState window, RequestContext context)
    {
        for (var attempt = 1; ; attempt++)
        {
            context.Check();
            var geometry = window.Geometry(app, context);
            SoftwareBitmap? bitmap;
            try
            {
                bitmap = await CaptureBitmap(window.Handle, geometry, context);
            }
            catch (NativeFailure failure) when (failure.Code == "WINDOW_CHANGED" && attempt < CaptureAttempts)
            {
                await Task.Delay(context.Config.PollIntervalMs, context.Cancellation).ConfigureAwait(false);
                continue;
            }
            using (bitmap)
            {
                // Capture pixels can differ from the visible window bounds; the Host maps screenshot pixels to those bounds.
                using var stream = new InMemoryRandomAccessStream();
                var encoder = await BitmapEncoder.CreateAsync(BitmapEncoder.PngEncoderId, stream);
                context.Check();
                encoder.SetSoftwareBitmap(bitmap);
                await encoder.FlushAsync();
                context.Check();
                if (4 * ((stream.Size + 2) / 3) > (ulong)context.Config.MaxResponseBytes)
                    throw new NativeFailure("NATIVE_RESPONSE_LIMIT", "The screenshot exceeds the configured response byte limit");
                var bytes = new byte[checked((int)stream.Size)];
                using (var reader = new DataReader(stream.GetInputStreamAt(0)))
                {
                    if (await reader.LoadAsync((uint)bytes.Length) != (uint)bytes.Length)
                        throw new NativeFailure("NATIVE_OPERATION", "The encoded screenshot could not be read completely");
                    reader.ReadBytes(bytes);
                }

                DesktopSession.RequireInteractive();
                WindowGeometry current;
                try
                {
                    current = window.Geometry(app, context);
                }
                catch (NativeFailure failure) when (failure.Code == "WINDOW_CHANGED" && attempt < CaptureAttempts)
                {
                    continue;
                }
                if (current.Pixels.Width != geometry.Pixels.Width || current.Pixels.Height != geometry.Pixels.Height || current.Dpi != geometry.Dpi)
                {
                    if (attempt < CaptureAttempts)
                    {
                        // Reposition to the latest geometry and capture again instead of reporting a stale frame.
                        continue;
                    }
                    throw new NativeFailure("WINDOW_CHANGED", "The window size or display scale changed during capture; capture the window again");
                }
                window.Observe(current);
                return new
                {
                    mimeType = "image/png", data = Convert.ToBase64String(bytes),
                    pixelWidth = bitmap.PixelWidth, pixelHeight = bitmap.PixelHeight,
                    windowId = window.Id.ToString(CultureInfo.InvariantCulture),
                    bounds = current.Bounds, coordinateSpace = "window-pixels",
                };
            }
        }
    }

    // Capture tries three ordered backends on one live, visible, non-minimized window:
    //   1. Windows Graphics Capture (GPU frame, best for composed/DWM content)
    //   2. PrintWindow with full content (renders the window itself, including layered popups)
    //   3. Desktop screen copy of the window bounds (last resort when the window rejects both)
    // Cancellation and structured window state failures (WINDOW_CHANGED / WINDOW_MINIMIZED) are not masked.
    private static async Task<SoftwareBitmap> CaptureBitmap(nint hwnd, WindowGeometry geometry, RequestContext context)
    {
        context.Check();
        RequireCapturableWindow(hwnd);
        Exception? captureError = null;
        if (IsSupported)
        {
            try
            {
                return await CaptureWithGraphicsCapture(hwnd, geometry, context).ConfigureAwait(false);
            }
            catch (OperationCanceledException) { throw; }
            catch (NativeFailure failure) when (IsWindowStateFailure(failure)) { throw; }
            catch (Exception error)
            {
                context.Check();
                RequireCapturableWindow(hwnd);
                captureError = error;
            }
        }
        else
        {
            captureError = new NativeFailure("UNSUPPORTED", "Windows Graphics Capture is not supported on this system");
        }

        try
        {
            return await CaptureWithPrintWindow(hwnd, geometry, context).ConfigureAwait(false);
        }
        catch (OperationCanceledException) { throw; }
        catch (NativeFailure failure) when (IsWindowStateFailure(failure)) { throw; }
        catch (Exception error)
        {
            context.Check();
            RequireCapturableWindow(hwnd);
            captureError = error;
        }

        try
        {
            return await CaptureWithDesktopCopy(hwnd, geometry, context).ConfigureAwait(false);
        }
        catch (OperationCanceledException) { throw; }
        catch (NativeFailure failure) when (IsWindowStateFailure(failure)) { throw; }
        catch (Exception error)
        {
            context.Check();
            // Report the first backend's structured error when every backend failed so callers keep the
            // provider contract (for example SCREENSHOT_TIMEOUT or NATIVE_OPERATION) rather than an opaque GDI error.
            if (captureError is NativeFailure native) throw new NativeFailure(native.Code, native.Message);
            if (captureError is not null)
                throw new NativeFailure("NATIVE_OPERATION", "Windows could not capture this window: " + captureError.Message);
            throw error;
        }
    }

    private static bool IsWindowStateFailure(NativeFailure failure)
        => failure.Code is "WINDOW_CHANGED" or "WINDOW_MINIMIZED";

    private static void RequireCapturableWindow(nint hwnd)
    {
        if (!Win32.IsWindow(hwnd) || !Win32.IsWindowVisible(hwnd))
            throw new NativeFailure("WINDOW_CHANGED", "The selected window disappeared during capture; capture the window again");
        if (Win32.IsIconic(hwnd))
            throw new NativeFailure("WINDOW_MINIMIZED", "Cannot capture a minimized window");
    }

    // Level 1: Windows Graphics Capture frame readback.
    private static async Task<SoftwareBitmap> CaptureWithGraphicsCapture(nint hwnd, WindowGeometry geometry, RequestContext context)
    {
        context.Check();
        GraphicsCaptureItem item;
        try { item = CreateItemForWindow(hwnd); }
        catch (Exception error) when (error is COMException or ArgumentException)
        {
            // Graphics Capture rejects some visible layered popups (for example Qt transient templates), while
            // PrintWindow's full-content mode can still read their rendered pixels. Fall back only for a live,
            // visible, non-minimized window so missing windows keep their structured WINDOW_CHANGED result.
            RequireCapturableWindow(hwnd);
            throw;
        }
        using var device = CreateCaptureDevice();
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
            RequireCapturableWindow(hwnd);
            using var frame = pool.TryGetNextFrame();
            if (frame is not null)
            {
                var contentSize = frame.ContentSize;
                if (contentSize.Width != size.Width || contentSize.Height != size.Height)
                    throw new NativeFailure("WINDOW_CHANGED", "The window size changed during capture; capture the window again");

                // Keep the frame alive until GPU readback settles, even when the request is cancelled.
                var bitmap = await SoftwareBitmap.CreateCopyFromSurfaceAsync(frame.Surface);
                if (context.Cancellation.IsCancellationRequested)
                {
                    bitmap.Dispose();
                    context.Check();
                }
                return bitmap;
            }
            await Task.Delay(context.Config.PollIntervalMs, context.Cancellation).ConfigureAwait(false);
        }
        throw new NativeFailure("SCREENSHOT_TIMEOUT", "No capture frame arrived before the deadline; the window may be minimized, closed, or unavailable for capture");
    }

    private static readonly SemaphoreSlim PrintWindowGate = new(1, 1);

    // Graphics Capture can refuse layered popup windows that are still visible and interactive. PrintWindow with
    // PW_RENDERFULLCONTENT renders the window itself without reading screen pixels behind other windows. The call is
    // synchronous, so it runs on a background thread while the request wait stays cancellable; a hung capture keeps
    // the gate until it returns, preventing retries from accumulating blocked threads.
    private static async Task<SoftwareBitmap> CaptureWithPrintWindow(nint hwnd, WindowGeometry geometry, RequestContext context)
    {
        context.Check();
        var width = geometry.Pixels.Width;
        var height = geometry.Pixels.Height;
        if (width <= 0 || height <= 0)
            throw new NativeFailure("WINDOW_CHANGED", "The window has no usable capture size");
        await PrintWindowGate.WaitAsync(context.Cancellation).ConfigureAwait(false);
        var completion = new TaskCompletionSource<byte[]>(TaskCreationOptions.RunContinuationsAsynchronously);
        var thread = new Thread(() =>
        {
            try { completion.TrySetResult(ReadWindowPixels(hwnd, width, height)); }
            catch (Exception error) { completion.TrySetException(error); }
            finally { PrintWindowGate.Release(); }
        })
        { IsBackground = true, Name = "cua-print-window-capture" };
        try { thread.Start(); }
        catch { PrintWindowGate.Release(); throw; }
        var pixels = await completion.Task.WaitAsync(context.Cancellation).ConfigureAwait(false);
        context.Check();
        return CreateSoftwareBitmap(pixels, width, height);
    }

    private static SoftwareBitmap CreateSoftwareBitmap(byte[] pixels, int width, int height)
    {
        using var writer = new DataWriter();
        writer.WriteBytes(pixels);
        var buffer = writer.DetachBuffer();
        return SoftwareBitmap.CreateCopyFromBuffer(buffer, BitmapPixelFormat.Bgra8, width, height, BitmapAlphaMode.Premultiplied);
    }

    // Level 3: copy the window's desktop rectangle through the screen DC. This is the last resort for windows
    // whose WGC item creation, frame wait and PrintWindow rendering all refuse (some layered popups and
    // non-composited GDI windows). It reads what is on screen, so it requires an interactive unlocked session.
    private static async Task<SoftwareBitmap> CaptureWithDesktopCopy(nint hwnd, WindowGeometry geometry, RequestContext context)
    {
        context.Check();
        var width = geometry.Pixels.Width;
        var height = geometry.Pixels.Height;
        if (width <= 0 || height <= 0)
            throw new NativeFailure("WINDOW_CHANGED", "The window has no usable capture size");
        await PrintWindowGate.WaitAsync(context.Cancellation).ConfigureAwait(false);
        var completion = new TaskCompletionSource<byte[]>(TaskCreationOptions.RunContinuationsAsynchronously);
        var left = geometry.Pixels.Left;
        var top = geometry.Pixels.Top;
        var thread = new Thread(() =>
        {
            try { completion.TrySetResult(ReadDesktopPixels(left, top, width, height)); }
            catch (Exception error) { completion.TrySetException(error); }
            finally { PrintWindowGate.Release(); }
        })
        { IsBackground = true, Name = "cua-desktop-copy-capture" };
        try { thread.Start(); }
        catch { PrintWindowGate.Release(); throw; }
        var pixels = await completion.Task.WaitAsync(context.Cancellation).ConfigureAwait(false);
        context.Check();
        return CreateSoftwareBitmap(pixels, width, height);
    }

    // Copies the visible desktop rectangle into an opaque BGRA buffer ready for PNG encoding.
    private static byte[] ReadDesktopPixels(int left, int top, int width, int height)
    {
        DesktopSession.RequireInteractive();
        using var bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
        using (var graphics = Graphics.FromImage(bitmap))
        {
            graphics.CopyFromScreen(left, top, 0, 0, new Size(width, height),
                CopyPixelOperation.SourceCopy | CopyPixelOperation.CaptureBlt);
        }
        var bytes = ReadOpaquePixels(bitmap, width, height);
        // A fully black desktop copy may come from a locked or inactive desktop; report it as unavailable.
        if (!HasVisibleContent(bytes))
            throw new NativeFailure("NATIVE_OPERATION", "Windows returned an empty window image; observe the window again before retrying");
        return bytes;
    }

    // Renders the window into a 32-bit BGRA buffer that is ready for PNG encoding.
    private static byte[] ReadWindowPixels(nint hwnd, int width, int height)
    {
        using var bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
        using (var graphics = Graphics.FromImage(bitmap))
        {
            var dc = graphics.GetHdc();
            try
            {
                if (!PrintWindow(hwnd, dc, PrintWindowRenderFullContent))
                    throw new NativeFailure("NATIVE_OPERATION", "Windows could not capture this window; observe it again before retrying");
            }
            finally { graphics.ReleaseHdc(dc); }
        }
        var bytes = ReadOpaquePixels(bitmap, width, height);
        // Some windows accept PrintWindow but paint nothing; reject blank output instead of returning a black image.
        if (!HasVisibleContent(bytes))
            throw new NativeFailure("NATIVE_OPERATION", "Windows returned an empty window image; observe the window again before retrying");
        return bytes;
    }

    // Reads a 32-bit bitmap into top-down BGRA bytes and makes the GDI alpha channel opaque.
    private static byte[] ReadOpaquePixels(Bitmap bitmap, int width, int height)
    {
        var rectangle = new Rectangle(0, 0, width, height);
        var data = bitmap.LockBits(rectangle, ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var stride = Math.Abs(data.Stride);
            var bytes = new byte[checked(width * height * 4)];
            for (var row = 0; row < height; row++)
            {
                var sourceRow = data.Stride >= 0 ? row : height - 1 - row;
                Marshal.Copy(data.Scan0 + sourceRow * stride, bytes, row * width * 4, width * 4);
            }
            // PrintWindow and desktop copies leave the GDI alpha channel untouched; make every pixel opaque.
            for (var index = 3; index < bytes.Length; index += 4) bytes[index] = 255;
            return bytes;
        }
        finally { bitmap.UnlockBits(data); }
    }

    private static bool HasVisibleContent(byte[] bytes)
    {
        for (var index = 0; index < bytes.Length; index += 4)
            if (bytes[index] != 0 || bytes[index + 1] != 0 || bytes[index + 2] != 0) return true;
        return false;
    }

    private const uint PrintWindowRenderFullContent = 2;

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PrintWindow(nint window, nint dc, uint flags);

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
}
