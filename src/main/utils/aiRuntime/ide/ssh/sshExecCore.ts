/**
 * SSH 一次性远端命令参数与命令构建核心。
 *
 * 口径：
 * - 只生成 OpenSSH 命令行参数与远端 shell 命令字符串，不启动进程；
 * - 远端路径/正则一律经 POSIX 单引号转义，禁止字面量拼接进 shell；
 * - Unix 平台默认启用 ControlMaster 复用（Windows OpenSSH 不支持多路复用则降级）；
 * - 搜索优先单条 `rg`，远端无 rg 时回退 `find`/`grep`，全程一次 exec。
 */
import { buildSshControlArgs } from './sshControlMasterCore';
import type { SshConfigDirectives } from './sshConfigCore';

/** 远端一次性执行目标（Profile 快照最小面） */
export interface SshRemoteExecTarget {
  /** 主机 */
  sshHost: string;
  /** 端口 */
  sshPort: number;
  /** 登录用户 */
  sshUser: string;
  /** 首个私钥文件 */
  sshIdentityFile?: string;
  /** 私钥文件清单 */
  sshIdentityFiles?: string[];
  /** 代理命令 */
  sshProxyCommand?: string;
  /** 跳板主机 */
  sshJumpHost?: string;
  /** 建连超时（毫秒） */
  sshReadyTimeout?: number;
  /** 心跳间隔（秒） */
  sshKeepAliveInterval?: number;
  /** 心跳丢失次数上限 */
  sshKeepAliveCountMax?: number;
}

/** 一次性执行参数构建入参 */
export interface BuildSshRemoteExecArgvParams {
  /** 远端执行目标 */
  target: SshRemoteExecTarget;
  /** 远端命令（已自行完成内部转义） */
  command: string;
  /** 用户主目录（ControlMaster 控制目录基准） */
  home: string;
  /** 运行平台 */
  platform?: NodeJS.Platform;
  /** 已解析的 ssh_config 指令 */
  config?: SshConfigDirectives;
  /** Profile 透传参数（识别用户自带复用参数） */
  extraArgs?: readonly string[];
  /** 是否已配置端口转发（复用会冲突） */
  hasPortForwarding?: boolean;
}

/** 一次性执行参数计划 */
export interface SshRemoteExecPlan {
  /** 可执行文件（平台相关 ssh/ssh.exe） */
  file: string;
  /** 参数 */
  args: string[];
  /** 自建复用控制目录（启用时） */
  controlDir?: string;
}

/** 远端搜索类型 */
export type SshRemoteSearchKind = 'grep' | 'glob';

/** 远端搜索命令构建入参 */
export interface BuildRemoteSearchCommandParams {
  /** 搜索类型 */
  kind: SshRemoteSearchKind;
  /** grep 内容正则（glob 未使用） */
  pattern: string;
  /** 远端绝对路径（文件或目录） */
  remotePath: string;
  /** grep 是否大小写敏感（缺省敏感） */
  caseSensitive?: boolean;
  /** 输出行数上限 */
  maxLines?: number;
}

/** 远端 grep 命中 */
export interface RemoteGrepMatch {
  /** 远端文件路径 */
  path: string;
  /** 行号 */
  line: number;
  /** 行内容 */
  text: string;
}

/** 默认远端搜索输出行数上限 */
const DEFAULT_REMOTE_SEARCH_MAX_LINES = 2000;

/**
 * POSIX 单引号转义（远端命令参数安全拼接）。
 * @param value 原文
 * @returns 单引号包裹的 shell 字面量
 */
export function escapeRemoteShellArg(value: string): string {
  return `'${String(value ?? '').replace(/'/g, `'"'"'`)}'`;
}

/**
 * 构建 ssh 一次性执行参数（BatchMode 非交互 + 平台默认 ControlMaster）。
 * @param params 构建入参
 * @returns 可执行文件与参数
 */
export function buildSshRemoteExecArgv(params: BuildSshRemoteExecArgvParams): SshRemoteExecPlan {
  const { target, command, home } = params;
  const platform = params.platform ?? process.platform;
  const args: string[] = ['-o', 'BatchMode=yes'];

  if (target.sshReadyTimeout && target.sshReadyTimeout > 0) {
    args.push('-o', `ConnectTimeout=${Math.max(1, Math.floor(target.sshReadyTimeout / 1000))}`);
  }
  if (target.sshKeepAliveInterval && target.sshKeepAliveInterval > 0) {
    args.push('-o', `ServerAliveInterval=${target.sshKeepAliveInterval}`);
    if (target.sshKeepAliveCountMax && target.sshKeepAliveCountMax > 0) {
      args.push('-o', `ServerAliveCountMax=${target.sshKeepAliveCountMax}`);
    }
  }
  if (target.sshProxyCommand) {
    args.push('-o', `ProxyCommand=${target.sshProxyCommand}`);
  }
  if (target.sshJumpHost) {
    args.push('-J', target.sshJumpHost);
  }

  // info Unix 默认开启 ControlMaster：一次性命令复用已建主连接，省去握手与认证
  const control = buildSshControlArgs({
    home,
    platform,
    config: params.config,
    extraArgs: params.extraArgs,
    hasPortForwarding: params.hasPortForwarding === true,
  });
  args.push(...control.args);

  for (const identity of collectIdentityFiles(target)) {
    args.push('-i', identity);
  }
  if (target.sshPort && target.sshPort !== 22) {
    args.push('-p', String(target.sshPort));
  }
  const destination = [target.sshUser, target.sshHost].filter(Boolean).join('@');
  if (destination) {
    args.push(destination);
  }
  if (command) {
    args.push(command);
  }

  return {
    file: platform === 'win32' ? 'ssh.exe' : 'ssh',
    args,
    ...(control.controlDir ? { controlDir: control.controlDir } : {}),
  };
}

/** 收集去重后的私钥文件清单 */
function collectIdentityFiles(target: SshRemoteExecTarget): string[] {
  const files = [...(target.sshIdentityFiles ?? []), target.sshIdentityFile ?? '']
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);
  return [...new Set(files)];
}

/**
 * 构建远端搜索命令（单次 exec；grep 优先 rg，glob 用 find 列表）。
 * @param params 搜索参数
 * @returns 远端 shell 命令字符串
 */
export function buildRemoteSearchCommand(params: BuildRemoteSearchCommandParams): string {
  const limit = Math.max(1, Math.floor(params.maxLines ?? DEFAULT_REMOTE_SEARCH_MAX_LINES));
  const pathArg = escapeRemoteShellArg(params.remotePath);
  if (params.kind === 'glob') {
    return `find ${pathArg} -type f -print 2>/dev/null | head -n ${limit}`;
  }
  const patternArg = escapeRemoteShellArg(params.pattern);
  const ignoreCase = params.caseSensitive === false ? '-i ' : '';
  const rg = `rg --line-number --no-heading --color never --no-messages --max-columns 400 --max-filesize 1M ${ignoreCase}-e ${patternArg} -- ${pathArg} 2>/dev/null`;
  const grep = `grep -R -n -I -E ${ignoreCase}-- ${patternArg} ${pathArg} 2>/dev/null`;
  return `if command -v rg >/dev/null 2>&1; then ${rg}; else ${grep}; fi | head -n ${limit}`;
}

/**
 * 解析 rg/grep 检索输出（`路径:行号:内容`；路径含冒号时按最后一段数字切分）。
 * @param stdout 命令标准输出
 * @returns 命中列表
 */
export function parseRemoteGrepOutput(stdout: string): RemoteGrepMatch[] {
  const matches: RemoteGrepMatch[] = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.replace(/\r$/, '');
    if (!line) continue;
    const matched = /^(.*):(\d+):(.*)$/.exec(line);
    if (!matched) continue;
    matches.push({
      path: matched[1],
      line: Number(matched[2]),
      text: matched[3],
    });
  }
  return matches;
}

/**
 * 解析 find 列表输出（每行一个远端文件路径）。
 * @param stdout 命令标准输出
 * @returns 文件路径列表（去空行）
 */
export function parseRemoteFindOutput(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.length > 0);
}

/**
 * 远端文件路径转 ssh:// URL（authority 为 Profile 名，路径逐段百分号编码）。
 * @param profileName Profile 名（解码后的可寻址名）
 * @param remotePath 远端绝对路径
 * @returns ssh:// URL
 */
export function buildSshRemoteFileUrl(profileName: string, remotePath: string): string {
  const normalized = remotePath.startsWith('/') ? remotePath : `/${remotePath}`;
  const encodedPath = normalized
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `ssh://${encodeURIComponent(profileName)}${encodedPath}`;
}
