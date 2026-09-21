// info Shell 解析公共模块
// info 提供跨模块复用的 shell 路径探测能力：
// info - Windows: 优先 PowerShell 7（pwsh），降级 Windows PowerShell 5.1
// info - POSIX: 从 PATH 解析可执行文件
import fs from 'node:fs';
import path from 'node:path';

/**
 * 从 PATH 中查找可执行文件
 * @param name - 文件名
 * @param env - 环境变量
 * @returns 找到的绝对路径；未找到返回 undefined
 */
export function resolveShellFromPath(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  // PATH 环境变量
  const envPath = env.PATH ?? '';

  // PATH 为空直接返回
  if (!envPath) {
    return undefined;
  }

  // 拆分 PATH 条目
  const entries = envPath.split(path.delimiter).filter(Boolean);

  // 逐条探测可执行文件
  for (const entry of entries) {
    // 当前候选路径
    const candidate = path.join(entry, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // 忽略缺失或非可执行条目
    }
  }

  return undefined;
}

/**
 * 解析 PowerShell 可执行文件路径
 * 优先 PowerShell 7（pwsh.exe），fallback 到 Windows PowerShell 5.1
 * @returns PowerShell 可执行文件路径
 */
export function resolvePowerShellPath(): string {
  // ProgramFiles 目录
  const programFiles =
    process.env.ProgramFiles || process.env.PROGRAMFILES || 'C:\\Program Files';

  // 优先：ProgramFiles\PowerShell\7\pwsh.exe（PowerShell 7）
  const pwsh7 = path.join(programFiles, 'PowerShell', '7', 'pwsh.exe');
  if (fs.existsSync(pwsh7)) {
    return pwsh7;
  }

  // 备选：ProgramW6432\PowerShell\7\pwsh.exe（64 位重定向安装路径）
  const programW6432 = process.env.ProgramW6432;
  if (programW6432 && programW6432 !== programFiles) {
    const pwsh7Alt = path.join(programW6432, 'PowerShell', '7', 'pwsh.exe');
    if (fs.existsSync(pwsh7Alt)) {
      return pwsh7Alt;
    }
  }

  // PATH 中的 pwsh.exe / pwsh（Store 版/便携版）
  const pwshInPath =
    resolveShellFromPath('pwsh.exe') ?? resolveShellFromPath('pwsh');
  if (pwshInPath) {
    return pwshInPath;
  }

  // 降级：System32\WindowsPowerShell\v1.0\powershell.exe（Windows PowerShell 5.1）
  const systemRoot = process.env.SystemRoot || process.env.WINDIR;
  if (systemRoot) {
    const candidate = path.join(
      systemRoot,
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    );
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  // 最终兜底
  return 'powershell.exe';
}

/**
 * 构建 PowerShell 交互式启动参数（强制 UTF-8 编码）
 * 中文 Windows 默认 console 编码为 GBK，agent TUI（opencode 等）输出 UTF-8 字节流
 * 会被 conpty 按 GBK 解码，多字节序列边界错乱导致 TUI 菜单内容错位与滚动残留；
 * 启动时强制 Input/Output/$OutputEncoding 均为 UTF-8，保证终端输出编码一致
 * @returns PowerShell 启动参数数组
 */
export function buildPowerShellInteractiveArgs(): string[] {
  return [
    '-NoLogo',
    '-NoExit',
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); [Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
  ];
}

/**
 * 构建 PTY 进程环境变量
 * 在继承父进程环境的基础上注入终端能力声明：
 * - TERM=xterm-256color：声明 256 色终端类型
 * - COLORTERM=truecolor：声明真彩色（24bit）支持
 * - TERM_PROGRAM：部分 CLI（如 Claude Code）依赖此变量识别宿主终端能力
 * 缺失时 TUI 程序会判定宿主无色彩能力，降级单色渲染并关闭交互高亮
 * @param baseEnv - 基础环境变量（通常为 process.env）
 * @returns 注入终端能力声明后的环境变量副本
 */
export function buildPtyEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  // 拷贝父进程环境变量，避免污染原对象
  const env: Record<string, string> = { ...baseEnv } as Record<string, string>;

  // 终端能力声明覆盖
  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  env.TERM_PROGRAM = 'yuan-terminal';

  return env;
}
