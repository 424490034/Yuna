// info Shell 选择与命令解析模块
// info 1. Windows 上优先 PowerShell 7（pwsh），fallback 到 Windows PowerShell 5.1
// info    原因：ipconfig/systeminfo 等通过 WriteConsole API 直写控制台，绕过 stdout 管道
// info          cmd.exe 捕获不到这些输出，PowerShell 可以正确捕获
// info 2. Node 18.20.2+ CVE-2024-27980 禁止直接 spawn .cmd/.bat，需用 cmd.exe /d /s /c 包装
// info 3. node 解析策略（方案 D）：
// info    - 全局 node 存在且版本 ≥ 18 → mise node 目录 append 到 PATH 末尾（全局优先）
// info    - 全局 node 不存在 或 版本 < 18 → mise node 目录 prepend 到 PATH 头部（mise node 兜底）
// info    - npm.cmd/npx.cmd 内部通过 PATH 自动找到正确的 node，无需显式解析
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { resolvePowerShellPath, resolveShellFromPath } from '../../../shell';
import { getMiseNodeBinDir } from '../../../binary/binaryEnv';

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
 * 解析 System32 下可信系统工具绝对路径
 * 裸名依赖 PATH 搜索，应用进程 PATH 受限时 spawn 会报 ENOENT（GUI 启动环境常见）
 * @param name - 系统工具文件名（如 cmd.exe / taskkill.exe）
 * @returns System32 绝对路径；非 Windows 原样返回裸名
 */
export function resolveTrustedWindowsSystemTool(name: string): string {
  if (process.platform !== 'win32') {
    return name;
  }
  const systemRoot =
    process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  return path.win32.join(systemRoot, 'System32', name);
}

/**
 * 解析可信的 System32/cmd.exe 路径
 * @returns cmd.exe 绝对路径
 */
export function resolveTrustedWindowsCmdExe(): string {
  return resolveTrustedWindowsSystemTool('cmd.exe');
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
 * 判断 shell 是否为旧版 Windows PowerShell 5.1（不支持 && / || 链操作符）
 * @param shellPath - shell 可执行文件路径
 * @returns true 表示 Windows PowerShell 5.1
 */
export function isLegacyWindowsPowerShell(shellPath: string): boolean {
  if (process.platform !== 'win32') {
    return false;
  }
  return path.basename(shellPath).toLowerCase().startsWith('powershell');
}

/**
 * 判断 shell 是否为 PowerShell 系列（Windows 命令兼容翻译的适用范围）
 * @param shellPath - shell 可执行文件路径
 * @returns true 表示 pwsh / powershell
 */
function isPowerShellFamily(shellPath: string): boolean {
  if (process.platform !== 'win32') {
    return false;
  }
  const base = path.basename(shellPath).toLowerCase();
  return base.startsWith('pwsh') || base.startsWith('powershell');
}

/** 命令链切分结果：引号外按 && / || 切分后的片段与操作符序列 */
type CommandChain = {
  /** 片段列表（保留原始空白） */
  segments: string[];
  /** 片段间的操作符序列（长度 = segments.length - 1） */
  operators: Array<'&&' | '||'>;
};

/**
 * 在引号外按 && / || 切分命令字符串
 * 单引号/双引号内的 && 与 || 不参与切分，双引号内的反引号转义跳过下一字符
 * @param command - 原始命令字符串
 * @returns 切分结果；无顶层链操作符时返回 null
 */
function splitCommandChain(command: string): CommandChain | null {
  const segments: string[] = [];
  const operators: Array<'&&' | '||'> = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < command.length; i++) {
    const char = command[i];

    // info 双引号内反引号为转义符，跳过下一字符
    if (inDouble && char === '`' && i + 1 < command.length) {
      current += char + command[i + 1];
      i++;
      continue;
    }

    // info 引号状态切换（PowerShell 单双引号不互相嵌套）
    if (char === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (char === '"' && !inSingle) {
      inDouble = !inDouble;
    }

    // info 引号外遇到链操作符则切分
    if (!inSingle && !inDouble) {
      const twoChars = command.slice(i, i + 2);
      if (twoChars === '&&' || twoChars === '||') {
        segments.push(current);
        operators.push(twoChars);
        current = '';
        i++;
        continue;
      }
    }

    current += char;
  }

  // info 无顶层链操作符：不翻译
  if (operators.length === 0) {
    return null;
  }

  segments.push(current);
  return { segments, operators };
}

/**
 * 改写单个片段中的 cmd 语法 cd /d（所有 PowerShell 版本均不识别 /d 参数）
 * 保留命令名大小写，仅移除 /d 标志
 * @param segment - 命令片段
 * @returns 改写后的片段
 */
function rewriteCdDrive(segment: string): string {
  return segment.replace(/^(\s*(?:cd|chdir))\s+\/[dD]\b/i, '$1');
}

/**
 * 规范化片段中的重定向符号空格（引号外）
 * PowerShell 5.1 对 `word>file`（无空格重定向）按字面量参数处理且不报错（cmd/bash 习惯写法），
 * 在重定向符前补空格（`word >file`，运算符后无需空格）；`2>`/`2>&1` 等流重定向与引号内内容不受影响
 * @param segment - 命令片段
 * @returns 规范化后的片段
 */
function normalizeRedirection(segment: string): string {
  let out = '';
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < segment.length; i++) {
    const char = segment[i];

    // info 双引号内反引号为转义符，跳过下一字符
    if (inDouble && char === '`' && i + 1 < segment.length) {
      out += char + segment[i + 1];
      i++;
      continue;
    }

    // info 引号状态切换
    if (char === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (char === '"' && !inSingle) {
      inDouble = !inDouble;
    }

    if (!inSingle && !inDouble && char === '>') {
      // info 前一字符为空白/数字（流重定向 2>）/其他重定向符号时不补空格
      const prev = out.slice(-1);
      const isStreamOrSpaced = /[\s\d>&|<({]/.test(prev);
      if (!isStreamOrSpaced) {
        out += ' ';
      }
      // info 追加重定向 >>
      if (segment[i + 1] === '>') {
        out += '>>';
        i++;
        continue;
      }
    }

    out += char;
  }

  return out;
}

/**
 * 片段级兼容改写：cd /d + 重定向空格规范化
 * @param segment - 命令片段
 * @returns 改写后的片段
 */
function normalizeSegment(segment: string): string {
  return normalizeRedirection(rewriteCdDrive(segment));
}

/**
 * 把引号外的 && / || 链翻译为 PowerShell 5.1 兼容形式
 * 使用跟踪变量平铺展开，完整保持 cmd 左结合语义：
 *   A && B || C → A; $v = $?; if ($v) { B; $v = $? }; if (-not $v) { C }
 * @param chain - 切分结果
 * @returns 翻译后的命令字符串
 */
function buildPowerShell51Chain(chain: CommandChain): string {
  const varName = '$yunaChainOk';
  const parts: string[] = [
    `${normalizeSegment(chain.segments[0]).trim()}; ${varName} = $?`,
  ];

  for (let i = 1; i < chain.segments.length; i++) {
    const operator = chain.operators[i - 1];
    const condition = operator === '&&' ? varName : `-not ${varName}`;
    const segment = normalizeSegment(chain.segments[i]).trim();
    parts.push(`if (${condition}) { ${segment}; ${varName} = $? }`);
  }

  return parts.join('; ');
}

/**
 * Windows PowerShell 命令兼容翻译
 * 解决模型输出 cmd/bash 习惯语法与 PowerShell 执行环境不匹配的问题：
 * 1. 所有 PowerShell 版本：cd /d X（cmd 专属）→ cd X（Set-Location 别名，跨盘等价）
 * 2. 所有 PowerShell 版本：word>file（无空格重定向，PS 5.1 按字面量静默处理）→ word > file
 * 3. Windows PowerShell 5.1：&& / ||（PS 7 起才支持）→ 跟踪变量平铺翻译，语义与 cmd 一致
 * 引号内的 && 与 || 不参与翻译
 * @param command - 原始命令字符串
 * @param shellPath - shell 可执行文件路径
 * @returns 翻译后的命令字符串（无需翻译时原样返回）
 */
export function translateCommandForShell(
  command: string,
  shellPath: string,
): string {
  if (!command || !isPowerShellFamily(shellPath)) {
    return command;
  }

  // info 无需兼容改写时直接返回，避免逐字符扫描命令
  if (
    !/>|&&|\|\||(?:^|[\s;])(?:cd|chdir)(?:\s|\/|$)/i.test(command)
  ) {
    return command;
  }

  // info 切分顶层链；无 && / || 时仅需处理 cd /d 与重定向规范化
  const chain = splitCommandChain(command);
  if (!chain) {
    const normalized = normalizeSegment(command);
    return normalized === command ? command : normalized;
  }

  // info PS 7+ 原生支持 && / ||，仅当存在兼容改写点时才重建命令
  if (!isLegacyWindowsPowerShell(shellPath)) {
    const rewritten = chain.segments.map((segment) => normalizeSegment(segment));
    const changed = rewritten.some(
      (segment, index) => segment !== chain.segments[index],
    );
    if (!changed) {
      return command;
    }
    return rewritten.reduce(
      (acc, segment, index) =>
        index === 0
          ? segment.trim()
          : `${acc} ${chain.operators[index - 1]} ${segment.trim()}`,
      '',
    );
  }

  return buildPowerShell51Chain(chain);
}

/** shell 配置缓存 */
let cachedShellConfig: { key: string; config: ShellConfig } | null = null;

/**
 * 构造 shell 配置缓存键，环境中的路径来源变化时重新解析
 * @returns 缓存键
 */
function getShellConfigCacheKey(): string {
  if (process.platform === 'win32') {
    return [
      'win32',
      process.env.PATH ?? '',
      process.env.ProgramFiles ?? '',
      process.env.PROGRAMFILES ?? '',
      process.env.ProgramW6432 ?? '',
      process.env.SystemRoot ?? '',
      process.env.WINDIR ?? '',
    ].join('\u0000');
  }
  return ['posix', process.env.PATH ?? '', process.env.SHELL ?? ''].join('\u0000');
}

/**
 * 清空 shell 配置缓存（测试用）
 */
export function resetShellConfigCacheForTest(): void {
  cachedShellConfig = null;
}

/**
 * 获取 shell 配置
 * Windows 上使用 PowerShell，POSIX 上根据 SHELL 环境变量或 PATH 解析
 * @returns shell 配置 { shell, args }
 */
export function getShellConfig(): ShellConfig {
  const cacheKey = getShellConfigCacheKey();
  const cached = cachedShellConfig;
  if (cached && cached.key === cacheKey) {
    return { shell: cached.config.shell, args: [...cached.config.args] };
  }

  const config = resolveShellConfig();
  cachedShellConfig = { key: cacheKey, config };
  return { shell: config.shell, args: [...config.args] };
}

/**
 * 解析当前平台的 shell 配置
 * @returns shell 配置
 */
function resolveShellConfig(): ShellConfig {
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
 * 为 PowerShell 子进程补充默认的遥测与更新检查行为，保留调用方显式配置
 * @param env - 原始环境变量
 * @param shellPath - shell 可执行文件路径
 * @returns 环境变量（无需修改时返回原对象）
 */
export function withPowerShellStartupEnvironment(
  env: NodeJS.ProcessEnv,
  shellPath: string,
): NodeJS.ProcessEnv {
  if (process.platform !== 'win32' || !isPowerShellFamily(shellPath)) {
    return env;
  }
  const hasKey = (key: string): boolean =>
    Object.keys(env).some((name) => name.toLowerCase() === key.toLowerCase());
  if (
    hasKey('POWERSHELL_TELEMETRY_OPTOUT') &&
    hasKey('POWERSHELL_UPDATECHECK')
  ) {
    return env;
  }
  return {
    ...env,
    ...(hasKey('POWERSHELL_TELEMETRY_OPTOUT')
      ? {}
      : { POWERSHELL_TELEMETRY_OPTOUT: '1' }),
    ...(hasKey('POWERSHELL_UPDATECHECK')
      ? {}
      : { POWERSHELL_UPDATECHECK: 'Off' }),
  };
}

/**
 * 获取 mise node 可执行文件所在目录（PATH 注入用）
 * 内置 node 已迁移到 mise 托管（~/.yuan-platform/bin/mise/installs/node/<version>/），
 * 由 BinaryManager.ensureMiseNodeRuntime 启动时幂等预装。
 * @returns 目录路径；不存在返回 null
 */
export function getMiseNodeDir(): string | null {
  const binDir = getMiseNodeBinDir();
  const nodeName = process.platform === 'win32' ? 'node.exe' : 'node';
  return fs.existsSync(path.join(binDir, nodeName)) ? binDir : null;
}

/** 全局 node 最低可用版本（低于此版本则视为不可用，使用 mise node 兜底） */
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
