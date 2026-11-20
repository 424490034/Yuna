// info Windows 打开应用脚本：Start-Process 启动目标并回传进程号
// info 目标与指定应用均以单引号字面量传入，脚本内不拼接执行任意命令

/** 转义 PowerShell 单引号字面量 */
export function quotePowerShellLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/** 构造打开应用脚本 */
export function buildOpenApplicationScript(target: string, app?: string): string {
  const targetLiteral = quotePowerShellLiteral(target);
  const launch = app
    ? `$proc = Start-Process -FilePath ${quotePowerShellLiteral(app)} -ArgumentList ${targetLiteral} -PassThru`
    : `$proc = Start-Process -FilePath ${targetLiteral} -PassThru`;
  return `
$ErrorActionPreference = 'Stop'
${launch}
[Console]::Out.WriteLine((ConvertTo-Json @{ ok = $true; processId = $proc.Id } -Compress))
`;
}
