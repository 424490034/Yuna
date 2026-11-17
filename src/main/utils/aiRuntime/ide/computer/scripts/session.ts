// info 会话与输入桌面探测脚本：读取 WTS 连接状态、输入桌面名与可见窗口数量

import { POWERSHELL_PRELUDE } from './common';

/** 会话探测超时（毫秒） */
export const SESSION_PROBE_TIMEOUT_MS = 10_000;

/** Windows 会话探测脚本 */
export const SESSION_PROBE_SCRIPT = `${POWERSHELL_PRELUDE}Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class YunaSessionProbe {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool CloseDesktop(IntPtr hDesktop);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool GetUserObjectInformation(IntPtr hObj, int nIndex, StringBuilder pvInfo, uint nLength, out uint lpnLengthNeeded);
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")]
  private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("wtsapi32.dll", SetLastError = true)]
  public static extern bool WTSQuerySessionInformation(IntPtr hServer, int sessionId, int wtsInfoClass, out IntPtr ppBuffer, out int pBytesReturned);
  [DllImport("wtsapi32.dll")]
  public static extern void WTSFreeMemory(IntPtr pMemory);
  public static int CountVisibleWindows() {
    int count = 0;
    EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
      if (IsWindowVisible(hWnd)) { count++; }
      return true;
    }, IntPtr.Zero);
    return count;
  }
  public static int QueryConnectState(int sessionId) {
    IntPtr buffer;
    int bytes;
    if (!WTSQuerySessionInformation(IntPtr.Zero, sessionId, 8, out buffer, out bytes)) { return -1; }
    try {
      if (bytes < 4 || buffer == IntPtr.Zero) { return -1; }
      return Marshal.ReadInt32(buffer);
    } finally {
      WTSFreeMemory(buffer);
    }
  }
}
"@
$sessionId = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
$connectState = [YunaSessionProbe]::QueryConnectState($sessionId)
$handle = [YunaSessionProbe]::OpenInputDesktop(0, $false, 0x0100)
$openError = [System.Runtime.InteropServices.Marshal]::GetLastWin32Error()
$desktopName = $null
if ($handle -ne [IntPtr]::Zero) {
  $builder = New-Object System.Text.StringBuilder 256
  $needed = 0
  if ([YunaSessionProbe]::GetUserObjectInformation($handle, 2, $builder, 512, [ref]$needed)) {
    $desktopName = $builder.ToString()
  }
  [void][YunaSessionProbe]::CloseDesktop($handle)
}
[ordered]@{
  ok = $true
  sessionId = $sessionId
  connectState = $connectState
  desktopName = $desktopName
  desktopError = $openError
  foregroundHandle = [YunaSessionProbe]::GetForegroundWindow().ToInt64()
  visibleWindowCount = [YunaSessionProbe]::CountVisibleWindows()
} | ConvertTo-Json -Compress
`;

/** 原始会话探测结果 */
export interface RawSessionProbe {
  ok: boolean;
  sessionId: number;
  connectState: number;
  desktopName: string | null;
  desktopError: number;
  foregroundHandle: number;
  visibleWindowCount: number;
}
