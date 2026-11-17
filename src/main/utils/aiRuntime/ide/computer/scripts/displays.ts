// info 显示器枚举脚本：以物理像素返回每个显示器的区域、工作区与缩放比例

import { DPI_AWARENESS_SETUP, POWERSHELL_PRELUDE } from './common';

/** 显示器枚举脚本 */
export const DISPLAYS_SCRIPT = `${POWERSHELL_PRELUDE}${DPI_AWARENESS_SETUP}Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class YunaDisplayProbe {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct MONITORINFOEX {
    public int cbSize;
    public RECT rcMonitor;
    public RECT rcWork;
    public uint dwFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string szDevice;
  }
  public class MonitorInfo {
    public string Device;
    public bool Primary;
    public int X;
    public int Y;
    public int Width;
    public int Height;
    public int WorkX;
    public int WorkY;
    public int WorkWidth;
    public int WorkHeight;
    public double ScaleFactor;
  }
  public delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdcMonitor, ref RECT lprcMonitor, IntPtr dwData);
  [DllImport("user32.dll")]
  public static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc callback, IntPtr data);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFOEX info);
  [DllImport("shcore.dll")]
  public static extern int GetDpiForMonitor(IntPtr hMonitor, int dpiType, out uint dpiX, out uint dpiY);
  public static MonitorInfo[] List() {
    List<MonitorInfo> result = new List<MonitorInfo>();
    EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, delegate(IntPtr hMonitor, IntPtr hdcMonitor, ref RECT rect, IntPtr data) {
      MONITORINFOEX info = new MONITORINFOEX();
      info.cbSize = Marshal.SizeOf(typeof(MONITORINFOEX));
      if (GetMonitorInfo(hMonitor, ref info)) {
        uint dpiX = 96;
        uint dpiY = 96;
        try { GetDpiForMonitor(hMonitor, 0, out dpiX, out dpiY); } catch { }
        result.Add(new MonitorInfo {
          Device = info.szDevice,
          Primary = (info.dwFlags & 1) != 0,
          X = info.rcMonitor.Left,
          Y = info.rcMonitor.Top,
          Width = info.rcMonitor.Right - info.rcMonitor.Left,
          Height = info.rcMonitor.Bottom - info.rcMonitor.Top,
          WorkX = info.rcWork.Left,
          WorkY = info.rcWork.Top,
          WorkWidth = info.rcWork.Right - info.rcWork.Left,
          WorkHeight = info.rcWork.Bottom - info.rcWork.Top,
          ScaleFactor = dpiX > 0 ? Math.Round((double)dpiX / 96.0, 3) : 1.0
        });
      }
      return true;
    }, IntPtr.Zero);
    return result.ToArray();
  }
}
"@
$items = @()
foreach ($monitor in [YunaDisplayProbe]::List()) {
  $items += [ordered]@{
    device = $monitor.Device
    primary = $monitor.Primary
    x = $monitor.X
    y = $monitor.Y
    width = $monitor.Width
    height = $monitor.Height
    workX = $monitor.WorkX
    workY = $monitor.WorkY
    workWidth = $monitor.WorkWidth
    workHeight = $monitor.WorkHeight
    scaleFactor = $monitor.ScaleFactor
  }
}
[ordered]@{ ok = $true; displays = $items } | ConvertTo-Json -Compress -Depth 5
`;

/** 原始显示器探测结果 */
export interface RawDisplayProbe {
  device: string;
  primary: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  workX: number;
  workY: number;
  workWidth: number;
  workHeight: number;
  scaleFactor: number;
}
