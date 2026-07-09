// info Shell 选择与命令解析模块
// info 1. Windows 上优先 PowerShell 7（pwsh），fallback 到 Windows PowerShell 5.1
// info    原因：ipconfig/systeminfo 等通过 WriteConsole API 直写控制台，绕过 stdout 管道
// info          cmd.exe 捕获不到这些输出，PowerShell 可以正确捕获
// info 2. Node 18.20.2+ CVE-2024-27980 禁止直接 spawn .cmd/.bat，需用 cmd.exe /d /s /c 包装
// info 3. node 解析策略（方案 D）：
// info    - 全局 node 存在且版本 ≥ 18 → 自带 node 目录 append 到 PATH 末尾（全局优先）
// info    - 全局 node 不存在 或 版本 < 18 → 自带 node 目录 prepend 到 PATH 头部（自带优先）
// info    - npm.cmd/npx.cmd 内部通过 PATH 自动找到正确的 node，无需显式解析
// info 路径解析参考 openclaw-cli.ts:getPackagedWindowsNodePath 与 uv-setup.ts:getBundledUvPath
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { resolvePowerShellPath, resolveShellFromPath } from '../../../shell';

/** shell 配置返回类型 */
export type ShellConfig = {
  /** shell 可执行文件路径 */
  shell: string;
  /** shell 启动参数（不含命令本身） */
  args: string[];
};

/** 子进程调用最终参数 */
export type ChildProcessInvocation = {
  /** 最终 spawn 的可执行文件 */
  command: string;
  /** 最终 spawn 的参数 */
  args: string[];
  /** 是否使用 cmd.exe 包装（影响 exitCode 兜底） */
  usesWindowsExitCodeShim: boolean;
  /** Windows 隐藏窗口（始终 true） */
  windowsHide: true;
  /** Windows verbatimArguments 标志 */
  windowsVerbatimArguments?: boolean;
};

// info cmd.exe 元字符正则，用于检测注入风险
const WINDOWS_UNSAFE_CMD_CHARS_RE = /[&|<>^%\r\n]/;

/**
 * 判断是否为 Windows .cmd/.bat 批处理命令
 * @param resolvedCommand - 已解析的命令路径
 * @returns true 表示是 .cmd/.bat 文件
 */
function isWindowsBatchCommand(resolvedCommand: string): boolean {
  if (process.platform !== 'win32') {
    return false;
  }
  const ext = path.extname(resolvedCommand).toLowerCase();
  return ext === '.cmd' || ext === '.bat';
}

/**
 * 转义 cmd.exe 单个参数
 * 检测到 cmd 元字符则抛错（避免注入），需要空格的加双引号
 * @param arg - 原始参数
 * @returns 转义后的参数
 */
function escapeForCmdExe(arg: string): string {
  if (WINDOWS_UNSAFE_CMD_CHARS_RE.test(arg)) {
    throw new Error(
      `不安全的 Windows cmd.exe 参数: ${JSON.stringify(arg)}，请在调用方使用显式 shell 包装。`,
    );
  }
  if (!arg.includes(' ') && !arg.includes('"')) {
    return arg;
  }
  return `"${arg.replace(/"/g, '""')}"`;
}

/**
 * 构造 cmd.exe 单行命令字符串
 * @param resolvedCommand - 已解析的命令
 * @param args - 命令参数
 * @returns 拼接后的命令行字符串
 */
function buildCmdExeCommandLine(
  resolvedCommand: string,
  args: string[],
): string {
  return [escapeForCmdExe(resolvedCommand), ...args.map(escapeForCmdExe)].join(
    ' ',
  );
}

/**
 * 解析可信的 System32/cmd.exe 路径
 * @returns cmd.exe 绝对路径
 */
function resolveTrustedWindowsCmdExe(): string {
  if (process.platform !== 'win32') {
    return 'cmd.exe';
  }
  const systemRoot =
    process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  return path.win32.join(systemRoot, 'System32', 'cmd.exe');
}

/**
 * 解析 POSIX shell 启动参数
 * @param shellPath - shell 路径
 * @returns shell 启动参数（如 ["--noprofile","--norc","-c"]）
 */
function getPosixShellArgs(shellPath: string): string[] {
  switch (path.basename(shellPath)) {
    case 'bash':
      return ['--noprofile', '--norc', '-c'];
    case 'zsh':
      return ['-f', '-c'];
    case 'fish':
      return ['--no-config', '-c'];
    default:
      return ['-c'];
  }
}

// info 非交互占位 shell（如 /usr/bin/false），常用于 LaunchDaemon 拒绝登录
const NON_INTERACTIVE_SHELLS = new Set(['false', 'nologin']);

/**
 * 判断是否为非交互占位 shell
 * @param shellPath - shell 路径
 * @returns true 表示是占位 shell
 */
function isNonInteractiveShell(shellPath: string): boolean {
  if (!shellPath) {
    return false;
  }
  return NON_INTERACTIVE_SHELLS.has(path.basename(shellPath));
}

/**
 * 获取 shell 配置
 * Windows 上使用 PowerShell，POSIX 上根据 SHELL 环境变量或 PATH 解析
 * @returns shell 配置 { shell, args }
 */
export function getShellConfig(): ShellConfig {
  if (process.platform === 'win32') {
    return {
      shell: resolvePowerShellPath(),
      args: ['-NoProfile', '-NonInteractive', '-Command'],
    };
  }
  const rawEnvShell = process.env.SHELL?.trim();
  const envShell =
    rawEnvShell && !isNonInteractiveShell(rawEnvShell)
      ? rawEnvShell
      : undefined;
  const shellName = envShell ? path.basename(envShell) : '';
  // info fish 不兼容常见 bashism，优先回退到 bash
  if (shellName === 'fish') {
    const bash = resolveShellFromPath('bash');
    if (bash) {
      return { shell: bash, args: getPosixShellArgs(bash) };
    }
    const sh = resolveShellFromPath('sh');
    if (sh) {
      return { shell: sh, args: getPosixShellArgs(sh) };
    }
  }
  if (envShell) {
    return { shell: envShell, args: getPosixShellArgs(envShell) };
  }
  const shell =
    resolveShellFromPath('sh') ?? resolveShellFromPath('bash') ?? 'sh';
  return { shell, args: getPosixShellArgs(shell) };
}

/**
 * 获取项目自带 node 所在目录
 * 参考 uv-setup.ts:getBundledUvPath 与 openclaw-cli.ts:getPackagedWindowsNodePath
 * - 打包模式：process.resourcesPath/bin/
 * - 开发模式：app.getAppPath()/resources/bin/<platform-arch>/
 * @returns 目录路径；不存在返回 null
 */
export function getBundledNodeDir(): string | null {
  const binName = process.platform === 'win32' ? 'node.exe' : 'node';
  let bundledNodePath: string;
  if (app.isPackaged) {
    bundledNodePath = path.join(process.resourcesPath, 'bin', binName);
  } else {
    const target = `${process.platform}-${process.arch}`;
    bundledNodePath = path.join(
      app.getAppPath(),
      'resources',
      'bin',
      target,
      binName,
    );
  }
  return fs.existsSync(bundledNodePath) ? path.dirname(bundledNodePath) : null;
}

/** 全局 node 最低可用版本（低于此版本则视为不可用，使用自带 node） */
export const MIN_GLOBAL_NODE_MAJOR_VERSION = 18;

/** 全局 node 检测结果缓存 */
let cachedGlobalNodeInfo:
  | { path: string; major: number; usable: boolean }
  | null
  | undefined;

/**
 * 从 node --version 输出解析主版本号
 * @param raw - node --version 原始输出（如 'v22.22.3\n'）
 * @returns 主版本号；解析失败返回 null
 */
function parseNodeMajorVersion(raw: string): number | null {
  const match = raw.match(/v?(\d+)\./);
  if (!match?.[1]) return null;
  const major = Number.parseInt(match[1], 10);
  return Number.isFinite(major) ? major : null;
}

/**
 * 检测 PATH 中是否含可用全局 node（版本 ≥ MIN_GLOBAL_NODE_MAJOR_VERSION）
 * 结果会被缓存，避免每次执行命令都 spawn 子进程
 * @param env - 用于查找的环境变量（默认 process.env）
 * @returns 检测结果；null 表示无全局 node
 */
export function detectGlobalNodeInfo(
  env: NodeJS.ProcessEnv = process.env,
): { path: string; major: number; usable: boolean } | null {
  if (cachedGlobalNodeInfo !== undefined) {
    return cachedGlobalNodeInfo;
  }
  const nodeName = process.platform === 'win32' ? 'node.exe' : 'node';
  const fromPath = resolveShellFromPath(nodeName, env);
  if (!fromPath) {
    cachedGlobalNodeInfo = null;
    return null;
  }
  try {
    // info 同步获取版本，避免每次命令执行都阻塞
    const result = spawnSync(fromPath, ['--version'], {
      encoding: 'utf8',
      timeout: 5_000,
      windowsHide: true,
      env,
    });
    const major = parseNodeMajorVersion(`${result.stdout ?? ''}`);
    if (major === null) {
      cachedGlobalNodeInfo = null;
      return null;
    }
    cachedGlobalNodeInfo = {
      path: fromPath,
      major,
      usable: major >= MIN_GLOBAL_NODE_MAJOR_VERSION,
    };
    return cachedGlobalNodeInfo;
  } catch {
    cachedGlobalNodeInfo = null;
    return null;
  }
}

/**
 * 判断全局 node 是否可用（存在且版本 ≥ 18）
 * 用于决定 PATH 注入策略：可用 → 末尾 append；不可用 → 头部 prepend
 * @returns true 表示全局 node 可用
 */
export function isGlobalNodeUsable(): boolean {
  return detectGlobalNodeInfo()?.usable ?? false;
}

/**
 * 解析子进程最终调用参数
 * 不再显式解析 npm/npx：方案 D 下 PATH 注入让 npm.cmd/npx.cmd 内部自动找到正确的 node
 * 仍处理 Windows 上 .cmd/.bat 文件的 CVE-2024-27980 EINVAL 问题（用 cmd.exe /d /s /c 包装）
 * @param params.argv - 原始 argv（首项为命令，其余为参数）
 * @param params.windowsVerbatimArguments - 是否启用 verbatimArguments
 * @returns 最终 spawn 参数
 */
export function resolveChildProcessInvocation(params: {
  argv: string[];
  windowsVerbatimArguments?: boolean;
}): ChildProcessInvocation {
  const resolvedCommand = params.argv[0] ?? '';
  const useCmdWrapper = isWindowsBatchCommand(resolvedCommand);
  return {
    command: useCmdWrapper ? resolveTrustedWindowsCmdExe() : resolvedCommand,
    args: useCmdWrapper
      ? [
          '/d',
          '/s',
          '/c',
          buildCmdExeCommandLine(resolvedCommand, params.argv.slice(1)),
        ]
      : params.argv.slice(1),
    usesWindowsExitCodeShim: process.platform === 'win32' && useCmdWrapper,
    windowsHide: true,
    windowsVerbatimArguments: useCmdWrapper
      ? true
      : params.windowsVerbatimArguments,
  };
}

/**
 * 通过 where 命令查找可执行文件（Windows）
 * @param name - 文件名
 * @returns 找到的路径；未找到返回 undefined
 */
export function resolveShellFromWhere(name: string): string | undefined {
  if (process.platform !== 'win32') {
    return undefined;
  }
  try {
    const result = spawnSync('where', [name], {
      encoding: 'utf8',
      timeout: 5_000,
      windowsHide: true,
    });
    if (result.status !== 0 || !result.stdout) {
      return undefined;
    }
    const firstMatch = result.stdout.trim().split(/\r?\n/)[0]?.trim();
    return firstMatch || undefined;
  } catch {
    return undefined;
  }
}
