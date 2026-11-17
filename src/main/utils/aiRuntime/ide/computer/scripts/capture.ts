// info 截图脚本：使用 GDI 按物理像素捕获指定区域并写入 PNG 文件
// info 截图失败时返回结构化错误，由上层决定是否因锁屏/安全桌面给出提示

import {
  ARGS_TOKEN,
  DPI_AWARENESS_SETUP,
  POWERSHELL_PRELUDE,
  withScriptArgs,
} from './common';

/** 截图能力探测脚本：仅在内存中捕获 16x16 区域，不落盘 */
export const CAPTURE_PROBE_SCRIPT = `# yuna-capture-probe
${POWERSHELL_PRELUDE}${DPI_AWARENESS_SETUP}Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class YunaCaptureProbeNative {
  [DllImport("user32.dll")]
  public static extern int GetSystemMetrics(int index);
}
"@
try {
  $originX = [YunaCaptureProbeNative]::GetSystemMetrics(76)
  $originY = [YunaCaptureProbeNative]::GetSystemMetrics(77)
  $bitmap = New-Object System.Drawing.Bitmap 16, 16
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try { $graphics.CopyFromScreen($originX, $originY, 0, 0, $bitmap.Size) } finally { $graphics.Dispose() }
  $result = [ordered]@{ ok = $true; width = $bitmap.Width; height = $bitmap.Height }
  $bitmap.Dispose()
  $result | ConvertTo-Json -Compress
} catch {
  [ordered]@{ ok = $false; code = 'CAPTURE_FAILED'; message = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;

/** 截图脚本模板：参数为绝对物理像素区域与输出文件路径 */
export const CAPTURE_SCRIPT_TEMPLATE = `# yuna-capture
${POWERSHELL_PRELUDE}${DPI_AWARENESS_SETUP}Add-Type -AssemblyName System.Drawing
try {
  $raw = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${ARGS_TOKEN}'))
  $spec = $raw | ConvertFrom-Json
  $bitmap = New-Object System.Drawing.Bitmap ([int]$spec.width), ([int]$spec.height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try { $graphics.CopyFromScreen([int]$spec.x, [int]$spec.y, 0, 0, $bitmap.Size) } finally { $graphics.Dispose() }
  $bitmap.Save([string]$spec.path, [System.Drawing.Imaging.ImageFormat]::Png)
  $result = [ordered]@{ ok = $true; path = [string]$spec.path; width = $bitmap.Width; height = $bitmap.Height }
  $bitmap.Dispose()
  $result | ConvertTo-Json -Compress
} catch {
  [ordered]@{ ok = $false; code = 'CAPTURE_FAILED'; message = $_.Exception.Message } | ConvertTo-Json -Compress
}
`;

/** 截图脚本参数 */
export interface CaptureScriptSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  path: string;
}

/** 构造截图脚本 */
export function buildCaptureScript(spec: CaptureScriptSpec): string {
  return withScriptArgs(CAPTURE_SCRIPT_TEMPLATE, spec);
}
