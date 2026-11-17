// info 窗口枚举脚本：真实读取 HWND、标题、类名、进程、物理像素边界与顶层层级顺序

import { DPI_AWARENESS_SETUP, POWERSHELL_PRELUDE } from './common';

/** 窗口枚举脚本 */
export const WINDOWS_SCRIPT = `${POWERSHELL_PRELUDE}${DPI_AWARENESS_SETUP}Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class YunaWindowProbe {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  public class WindowInfo {
    public long Handle;
    public string Title;
    public string ClassName;
    public int ProcessId;
    public int X;
    public int Y;
    public int Width;
    public int Height;
    public bool Minimized;
    public bool ToolWindow;
  }
  private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")]
  private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);
  [DllImport("user32.dll")]
  private static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")]
  private static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern int GetClassName(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")]
  private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")]
  private static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")]
  private static extern int GetWindowLong(IntPtr hWnd, int index);
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();
  [DllImport("dwmapi.dll")]
  private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out RECT value, int size);
  [DllImport("dwmapi.dll")]
  private static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);
  public static WindowInfo[] List() {
    List<WindowInfo> result = new List<WindowInfo>();
    EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
      if (!IsWindowVisible(hWnd)) { return true; }
      int exStyle = GetWindowLong(hWnd, -20);
      bool toolWindow = (exStyle & 0x80) != 0;
      bool appWindow = (exStyle & 0x40000) != 0;
      if (toolWindow && !appWindow) { return true; }
      int cloaked = 0;
      if (DwmGetWindowAttribute(hWnd, 14, out cloaked, 4) == 0 && cloaked != 0) { return true; }
      RECT rect;
      if (DwmGetWindowAttribute(hWnd, 9, out rect, Marshal.SizeOf(typeof(RECT))) != 0) {
        if (!GetWindowRect(hWnd, out rect)) { return true; }
      }
      int width = rect.Right - rect.Left;
      int height = rect.Bottom - rect.Top;
      if (width < 10 || height < 10) { return true; }
      StringBuilder title = new StringBuilder(1024);
      GetWindowText(hWnd, title, 1024);
      if (title.Length == 0 && !appWindow) { return true; }
      StringBuilder className = new StringBuilder(256);
      GetClassName(hWnd, className, 256);
      uint processId;
      GetWindowThreadProcessId(hWnd, out processId);
      result.Add(new WindowInfo {
        Handle = hWnd.ToInt64(),
        Title = title.ToString(),
        ClassName = className.ToString(),
        ProcessId = (int)processId,
        X = rect.Left,
        Y = rect.Top,
        Width = width,
        Height = height,
        Minimized = IsIconic(hWnd),
        ToolWindow = toolWindow
      });
      return true;
    }, IntPtr.Zero);
    return result.ToArray();
  }
}
"@
$foreground = [YunaWindowProbe]::GetForegroundWindow().ToInt64()
$items = @()
foreach ($window in [YunaWindowProbe]::List()) {
  $processName = $null
  $processPath = $null
  try {
    $process = [System.Diagnostics.Process]::GetProcessById($window.ProcessId)
    $processName = $process.ProcessName
    try { $processPath = $process.MainModule.FileName } catch { $processPath = $null }
  } catch {
    $processName = $null
  }
  $items += [ordered]@{
    handle = $window.Handle
    title = $window.Title
    className = $window.ClassName
    processId = $window.ProcessId
    processName = $processName
    processPath = $processPath
    x = $window.X
    y = $window.Y
    width = $window.Width
    height = $window.Height
    minimized = $window.Minimized
    active = ($window.Handle -eq $foreground)
  }
}
[ordered]@{ ok = $true; foregroundHandle = $foreground; windows = $items } | ConvertTo-Json -Compress -Depth 5
`;

/** 原始窗口探测结果 */
export interface RawWindowProbe {
  handle: number;
  title: string;
  className: string;
  processId: number;
  processName: string | null;
  processPath: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  active: boolean;
}
