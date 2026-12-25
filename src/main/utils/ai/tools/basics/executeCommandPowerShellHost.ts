/** 会话型 PowerShell 宿主脚本参数 */
export type PowerShellHostScriptParams = {
  /** 本机命令管道名称 */
  pipeName: string;
  /** 结果行前缀标识 */
  marker: string;
};

/**
 * 构造会话型 PowerShell 宿主脚本
 * 脚本从命名管道读取 Base64 命令，在当前作用域执行并保留变量、函数、目录与环境变量；
 * 命令完成后在标准输出写入包含退出码与当前目录的结果行
 * @param params - 管道名称与结果标识
 * @returns 可直接作为 EncodedCommand 传入的脚本
 */
export function buildPowerShellHostScript(
  params: PowerShellHostScriptParams,
): string {
  return [
    "$ErrorActionPreference = 'Continue'",
    "$ProgressPreference = 'SilentlyContinue'",
    `$marker = '${params.marker}'`,
    `$pipeName = '${params.pipeName}'`,
    "[Console]::SetIn([System.IO.TextReader]::Null)",
    "$pipe = New-Object System.IO.Pipes.NamedPipeClientStream('.', $pipeName, [System.IO.Pipes.PipeDirection]::In)",
    '$pipe.Connect(10000)',
    '$reader = New-Object System.IO.StreamReader($pipe, [System.Text.Encoding]::UTF8)',
    'while ($true) {',
    '  $line = $reader.ReadLine()',
    '  if ($null -eq $line) { break }',
    '  if ([string]::IsNullOrWhiteSpace($line)) { continue }',
    '  $command = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($line))',
    '  $global:LASTEXITCODE = $null',
    '  $failed = $false',
    '  try {',
    '    . { Invoke-Expression $command } | Out-String -Width 4096 -Stream | ForEach-Object { [Console]::Out.WriteLine($_) }',
    '  } catch {',
    '    [Console]::Error.WriteLine($_.Exception.Message)',
    '    $failed = $true',
    '  }',
    '  if ($failed) { $code = 1 } elseif ($null -ne $LASTEXITCODE) { $code = [int]$LASTEXITCODE } else { $code = 0 }',
    "  $payload = @{ code = $code; cwd = (Get-Location).Path } | ConvertTo-Json -Compress",
    '  [Console]::Out.WriteLine($marker + [System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($payload)))',
    '  [Console]::Out.Flush()',
    "  [Console]::Error.WriteLine($marker + 'END')",
    '  [Console]::Error.Flush()',
    '}',
    '$reader.Dispose()',
    '$pipe.Dispose()',
  ].join('\r\n');
}
