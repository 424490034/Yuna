// info 显示常亮保持脚本：以 SetThreadExecutionState 阻止显示器休眠，标准输入关闭即释放
// info 脚本只持有当前线程的断言；父进程退出导致输入 EOF 时自动清理，不留常亮残留

/** 显示常亮保持脚本 */
export const DISPLAY_HOLD_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -Namespace YunaDisplay -Name Native -MemberDefinition @'
[DllImport("kernel32.dll", SetLastError = true)]
public static extern uint SetThreadExecutionState(uint esFlags);
'@
# ES_CONTINUOUS | ES_DISPLAY_REQUIRED
$null = [YunaDisplay.Native]::SetThreadExecutionState([uint32]2147483650)
[Console]::Out.WriteLine('READY')
[Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if ($line.Trim() -eq 'release') { break }
}
# ES_CONTINUOUS
$null = [YunaDisplay.Native]::SetThreadExecutionState([uint32]2147483648)
`;
