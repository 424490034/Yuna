// info PowerShell 脚本公共片段：关闭进度噪声、声明 DPI 感知并注入 Base64 参数

/** 每个脚本固定前置，避免进度流写入 stderr 干扰 JSON 解析 */
export const POWERSHELL_PRELUDE = `$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
`;

/** DPI 感知设置：保证显示器与截图坐标使用真实物理像素 */
export const DPI_AWARENESS_SETUP = `Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class YunaDpiContext {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
}
"@
[void][YunaDpiContext]::SetProcessDpiAwarenessContext([IntPtr](-4))
`;

/** 参数占位符 */
export const ARGS_TOKEN = '__YUNA_ARGS_B64__';

/** 将参数对象编码为 Base64 JSON */
export function encodeScriptArgs(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
}

/** 把 Base64 参数写入脚本占位符 */
export function withScriptArgs(script: string, value: unknown): string {
  return script.split(ARGS_TOKEN).join(encodeScriptArgs(value));
}
