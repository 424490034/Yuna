// info 输入 worker 脚本：常驻 PowerShell 进程通过 stdin/stdout JSON 行协议执行真实输入注入
// info 输入原语集中在 C# 静态方法中，避免 PowerShell 对嵌套结构体字段赋值失效
// info 注入前检查物理 Escape，检测到即停止并锁定；文本只注入不回显

/** 输入 worker 启动超时（毫秒） */
export const INPUT_WORKER_START_TIMEOUT_MS = 5_000;

/** 输入 worker 单次动作默认超时（毫秒） */
export const INPUT_WORKER_ACTION_TIMEOUT_MS = 30_000;

/** 输入 worker 脚本 */
export const INPUT_WORKER_SCRIPT = `$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class YunaInput {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool GetCursorPos(out POINT point);
  [DllImport("user32.dll")]
  public static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll", SetLastError = true)]
  private static extern void mouse_event(uint flags, int dx, int dy, int data, UIntPtr extra);
  [DllImport("user32.dll", SetLastError = true)]
  private static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll", SetLastError = true)]
  private static extern uint SendInput(uint count, INPUT[] inputs, int size);
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)]
  private struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)]
  private struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)]
  private struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)]
  private struct INPUT { public uint type; public INPUTUNION u; }
  private const uint MouseDown = 0x0002;
  private const uint MouseUp = 0x0004;
  private const uint MouseWheel = 0x0800;
  private const uint MouseHWheel = 0x1000;
  private const uint KeyUp = 0x0002;
  private const uint UnicodeFlag = 0x0004;
  private static void Check(bool ok, string action) {
    if (!ok) { throw new Win32Exception(Marshal.GetLastWin32Error(), action + " 失败"); }
  }
  public static bool EscapePressed() {
    return (GetAsyncKeyState(0x1B) & 0x8000) != 0;
  }
  public static void MoveTo(int x, int y) {
    Check(SetCursorPos(x, y), "SetCursorPos");
  }
  public static int[] Cursor() {
    POINT point;
    Check(GetCursorPos(out point), "GetCursorPos");
    return new int[] { point.X, point.Y };
  }
  public static void MouseButton(string button, bool down) {
    uint flag = button == "right" ? 0x0008u : button == "middle" ? 0x0020u : MouseDown;
    if (button == "right" && !down) { flag = 0x0010u; }
    else if (button == "middle" && !down) { flag = 0x0040u; }
    else if (button == "left" && !down) { flag = MouseUp; }
    mouse_event(flag, 0, 0, 0, UIntPtr.Zero);
  }
  public static void Wheel(int vertical, int horizontal) {
    if (vertical != 0) { mouse_event(MouseWheel, 0, 0, vertical, UIntPtr.Zero); }
    if (horizontal != 0) { mouse_event(MouseHWheel, 0, 0, horizontal, UIntPtr.Zero); }
  }
  public static void Key(ushort virtualKey, bool up) {
    keybd_event((byte)(virtualKey & 0xFF), 0, up ? KeyUp : 0u, UIntPtr.Zero);
  }
  public static void Unicode(ushort codeUnit) {
    INPUT down = new INPUT();
    down.type = 1;
    down.u.ki.wScan = codeUnit;
    down.u.ki.dwFlags = UnicodeFlag;
    INPUT up = new INPUT();
    up.type = 1;
    up.u.ki.wScan = codeUnit;
    up.u.ki.dwFlags = UnicodeFlag | KeyUp;
    if (SendInput(2, new INPUT[] { down, up }, Marshal.SizeOf(typeof(INPUT))) != 2) {
      throw new Win32Exception(Marshal.GetLastWin32Error(), "SendInput 文本注入失败");
    }
  }
}
"@
[void][YunaInput]::SetProcessDpiAwarenessContext([IntPtr](-4))
$script:escaped = $false
function Test-Escape {
  if ([YunaInput]::EscapePressed()) {
    $script:escaped = $true
    return $true
  }
  return $script:escaped
}
function Move-Path($points) {
  foreach ($point in $points) {
    if (Test-Escape) { return $false }
    [YunaInput]::MoveTo([int]$point.x, [int]$point.y)
    Start-Sleep -Milliseconds 6
  }
  return $true
}
$while = $true
while ($while -and (($line = [Console]::In.ReadLine()) -ne $null)) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  $id = ''
  try {
    $request = $line | ConvertFrom-Json
    $id = [string]$request.id
    $action = $request.action
    $kind = [string]$action.kind
    if ($kind -eq 'resume') {
      $script:escaped = $false
      [Console]::Out.WriteLine((@{ id = $id; ok = $true; result = @{ kind = 'resume' } } | ConvertTo-Json -Compress))
      continue
    }
    if ($kind -eq 'ping') {
      [Console]::Out.WriteLine((@{ id = $id; ok = $true; result = @{ kind = 'ping' } } | ConvertTo-Json -Compress))
      continue
    }
    if ($kind -eq 'close') {
      [Console]::Out.WriteLine((@{ id = $id; ok = $true; result = @{ kind = 'close' } } | ConvertTo-Json -Compress))
      break
    }
    if (Test-Escape) {
      [Console]::Out.WriteLine((@{ id = $id; ok = $false; code = 'ESCAPE_STOPPED'; reason = '用户按下 Escape 停止输入' } | ConvertTo-Json -Compress))
      continue
    }
    $finalX = 0
    $finalY = 0
    $characters = 0
    if ($kind -eq 'pointer') {
      $position = [YunaInput]::Cursor()
      $finalX = $position[0]
      $finalY = $position[1]
    } elseif ($kind -eq 'move') {
      if (-not (Move-Path $action.points)) { throw 'ESCAPE' }
      $finalX = [int]$action.points[-1].x
      $finalY = [int]$action.points[-1].y
    } elseif ($kind -eq 'click') {
      if (-not (Move-Path $action.points)) { throw 'ESCAPE' }
      $button = if ($action.button) { [string]$action.button } else { 'left' }
      $clicks = if ($action.clicks) { [int]$action.clicks } else { 1 }
      $finalX = [int]$action.points[-1].x
      $finalY = [int]$action.points[-1].y
      for ($index = 0; $index -lt $clicks; $index += 1) {
        [YunaInput]::MouseButton($button, $true)
        [YunaInput]::MouseButton($button, $false)
        Start-Sleep -Milliseconds 40
      }
    } elseif ($kind -eq 'drag') {
      $first = $action.points[0]
      [YunaInput]::MoveTo([int]$first.x, [int]$first.y)
      $button = if ($action.button) { [string]$action.button } else { 'left' }
      [YunaInput]::MouseButton($button, $true)
      if (-not (Move-Path $action.points)) {
        [YunaInput]::MouseButton($button, $false)
        throw 'ESCAPE'
      }
      $last = $action.points[-1]
      [YunaInput]::MoveTo([int]$last.x, [int]$last.y)
      [YunaInput]::MouseButton($button, $false)
      $finalX = [int]$last.x
      $finalY = [int]$last.y
    } elseif ($kind -eq 'type') {
      $text = [string]$action.text
      foreach ($char in $text.ToCharArray()) {
        if (Test-Escape) { throw 'ESCAPE' }
        [YunaInput]::Unicode([uint16]$char)
        Start-Sleep -Milliseconds 8
      }
      $characters = $text.Length
    } elseif ($kind -eq 'keys') {
      foreach ($step in $action.steps) {
        if (Test-Escape) { throw 'ESCAPE' }
        [YunaInput]::Key([uint16]$step.virtualKey, [bool]$step.up)
        Start-Sleep -Milliseconds 12
      }
    } elseif ($kind -eq 'scroll') {
      $deltaY = if ($action.deltaY) { [int]$action.deltaY * 120 } else { 0 }
      $deltaX = if ($action.deltaX) { [int]$action.deltaX * 120 } else { 0 }
      [YunaInput]::Wheel($deltaY, $deltaX)
    } else {
      throw "未知输入动作 $kind"
    }
    $position = [YunaInput]::Cursor()
    $finalX = $position[0]
    $finalY = $position[1]
    $result = @{ kind = $kind; x = $finalX; y = $finalY; characters = $characters }
    [Console]::Out.WriteLine((@{ id = $id; ok = $true; result = $result } | ConvertTo-Json -Compress))
  } catch {
    $message = $_.Exception.Message
    if ($message -eq 'ESCAPE') {
      $script:escaped = $true
      [Console]::Out.WriteLine((@{ id = $id; ok = $false; code = 'ESCAPE_STOPPED'; reason = '用户按下 Escape 停止输入' } | ConvertTo-Json -Compress))
    } else {
      [Console]::Out.WriteLine((@{ id = $id; ok = $false; code = 'INPUT_FAILED'; reason = $message } | ConvertTo-Json -Compress))
    }
  }
}
`;

