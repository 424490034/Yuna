/**
 * 二进制环境变量工具
 * 提供二进制搜索路径、PATH 合并等环境变量工具
 */
import { delimiter, join, resolve } from 'path';
import { homedir } from 'os';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'fs';
import { aiLogger } from '../logger';

/**
 * 获取运行时二进制目录
 * 路径：~/.yuan-platform/bin
 */
export function getRuntimeBinDir(): string {
  const dir = resolve(join(homedir(), '.yuan-platform', 'bin'));
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * 获取 shims 目录
 * 路径：~/.yuan-platform/bin/shims
 */
export function getBinaryShimsDir(): string {
  return join(getRuntimeBinDir(), 'shims');
}

/**
 * 获取二进制搜索路径列表（按优先级顺序）
 * 1. mise shims 目录（mise reshim 生成的工具 shim，PATH 最前保证命中托管版本）
 * 2. 运行时二进制目录
 * info MinGit 不在此列：作为 last-resort git 由 launcher 追加到启动 PATH 尾部（见 getMinGitCmdDirIfExists）
 */
export function getBinarySearchDirs(): string[] {
  return [getMiseShimsDir(), getRuntimeBinDir()];
}

/**
 * 获取 runtime 目录下 mise 数据根目录（MISE_DATA_DIR）
 * 路径：~/.yuan-platform/bin/mise
 * 所有 mise 安装的 runtime/tool 与状态均隔离在此，避免污染用户系统级 mise 环境
 */
export function getMiseDir(): string {
  return join(getRuntimeBinDir(), 'mise');
}

/**
 * 获取 mise 可执行文件目录
 * 路径：~/.yuan-platform/bin（与 rg 等 bundled 二进制同目录，由 BinaryManager 解包）
 */
export function getMiseBinDir(): string {
  return getRuntimeBinDir();
}

/**
 * 获取 mise 可执行文件完整路径
 * - win32：mise.exe（自带 mise-shim.exe 同目录）
 * - darwin/linux：mise
 */
export function getMiseExecutablePath(): string {
  return join(getMiseBinDir(), process.platform === 'win32' ? 'mise.exe' : 'mise');
}

/**
 * 获取 mise shims 目录
 * 路径：~/.yuan-platform/bin/mise/shims
 * mise reshim 后在该目录创建工具 shims（node、claude、codex 等）
 */
export function getMiseShimsDir(): string {
  return join(getMiseDir(), 'shims');
}

/**
 * 获取内置 gh CLI 可执行文件完整路径
 * 路径：~/.yuan-platform/bin/gh(.exe)，由 BinaryManager 从打包资源解包
 * 供 builtin.github MCP server 优先调用（系统 PATH 的 gh 作为 execFile 兜底）
 */
export function getGhExecutablePath(): string {
  return join(getRuntimeBinDir(), process.platform === 'win32' ? 'gh.exe' : 'gh');
}

/**
 * 确保 shims 目录内有 mise.exe 宿主（Windows 专用，幂等）
 * info Windows 原生 shim（mise-shim.exe 副本）按「同目录 mise.exe」定位宿主；
 * info mise reshim 只重写工具 shim 不复制宿主，缺 mise.exe 时全部 shim 报
 * info 「failed to execute mise: program not found」立即退出（DSH/claude/codex 全受影响）
 * info 幂等：内容一致跳过；任何异常仅告警不阻断（失败时 PATH 上的 mise bin 目录兜底）
 */
export function ensureMiseShimHost(): void {
  if (process.platform !== 'win32') return;
  try {
    const source = getMiseExecutablePath();
    if (!existsSync(source)) return;
    const target = join(getMiseShimsDir(), 'mise.exe');
    if (existsSync(target)) {
      const srcStat = statSync(source);
      const dstStat = statSync(target);
      // info 大小与修改时间一致视为同版本，跳过复制（避免每次安装的磁盘写入）
      if (srcStat.size === dstStat.size && srcStat.mtimeMs === dstStat.mtimeMs) return;
      // info 内容一致也跳过（mtime 变了但字节相同，如 mise 自更新到同版本）
      if (readFileSync(source).equals(readFileSync(target))) return;
    }
    mkdirSync(getMiseShimsDir(), { recursive: true });
    copyFileSync(source, target);
    aiLogger.info('[BinaryEnv] 已同步 mise.exe 到 shims 目录（Windows shim 宿主定位依赖）');
  } catch (error) {
    aiLogger.warn(`[BinaryEnv] 同步 mise shim 宿主失败（不阻断）: ${String(error)}`);
  }
}

/**
 * 获取 mise 配置目录（MISE_CONFIG_DIR）
 * 路径：~/.yuan-platform/bin/mise/config
 * mise use -g 的全局 config.toml 落在该目录，隔离用户系统配置
 */
export function getMiseConfigDir(): string {
  return join(getMiseDir(), 'config');
}

/**
 * 获取 mise 缓存目录（MISE_CACHE_DIR）
 * 路径：~/.yuan-platform/bin/mise/cache
 */
export function getMiseCacheDir(): string {
  return join(getMiseDir(), 'cache');
}

/**
 * 获取 mise 状态目录（MISE_STATE_DIR）
 * 路径：~/.yuan-platform/bin/mise/state
 */
export function getMiseStateDir(): string {
  return join(getMiseDir(), 'state');
}

/**
 * 获取 mise 已安装工具目录
 * 路径：~/.yuan-platform/bin/mise/installs
 */
export function getMiseInstallsDir(): string {
  return join(getMiseDir(), 'installs');
}

// info mise 自动管理的 node runtime 版本（与内置绑定 node 同版本，平台内统一）
export const MISE_NODE_VERSION = '24.19.0';

/**
 * 获取 mise node runtime 安装目录
 * 路径：~/.yuan-platform/bin/mise/installs/node/24.19.0
 * 该目录为完整 node 发行（win32 下 node.exe/npm.cmd 在根，posix 下在 bin/）
 */
export function getMiseNodeDir(): string {
  return join(getMiseInstallsDir(), 'node', MISE_NODE_VERSION);
}

/**
 * 获取 mise node 可执行文件所在目录（PATH 注入用）
 * - win32：node 发行根目录（node.exe、npm.cmd、npx.cmd 均在根）
 * - darwin/linux：bin/ 子目录
 */
export function getMiseNodeBinDir(): string {
  return process.platform === 'win32'
    ? getMiseNodeDir()
    : join(getMiseNodeDir(), 'bin');
}

/**
 * 获取 mise node 可执行文件完整路径
 * 缺失时（node runtime 尚未经 mise 安装）返回路径，由调用方决定回退策略
 */
export function getMiseNodeExecutablePath(): string {
  return join(getMiseNodeBinDir(), process.platform === 'win32' ? 'node.exe' : 'node');
}

/**
 * 获取 MinGit 运行时目录
 * 路径：~/.yuan-platform/bin/mingit
 * 由 initBinaryManager 解包（Windows 平台，last-resort git 生效路径）
 */
export function getMinGitDir(): string {
  return join(getRuntimeBinDir(), 'mingit');
}

/**
 * 获取 MinGit cmd 目录（git.exe 所在目录）
 * 路径：~/.yuan-platform/bin/mingit/cmd
 */
export function getMinGitCmdDir(): string {
  return join(getMinGitDir(), 'cmd');
}

/**
 * 获取 MinGit cmd 目录（仅 Windows 且 git.exe 已解包存在时返回）
 * 作为 last-resort git 追加到启动 PATH 尾部（launcher 消费）：无系统 git 时让
 * CLI 仍能解析 bare git，系统/mise/PATH 已有 git 始终优先；非 Windows 或未解包返回 null
 */
export function getMinGitCmdDirIfExists(): string | null {
  if (process.platform !== 'win32') return null;
  const cmdDir = getMinGitCmdDir();
  return existsSync(join(cmdDir, 'git.exe')) ? cmdDir : null;
}

/**
 * 获取 MinGit usr/bin 目录（包含 shell 工具）
 * 路径：~/.yuan-platform/bin/mingit/usr/bin
 */
export function getMinGitUsrBinDir(): string {
  return join(getMinGitDir(), 'usr', 'bin');
}

/**
 * 获取隔离的 mise 执行环境变量
 * 所有 MISE_* 目录均指向 ~/.yuan-platform/bin/mise 下，与用户系统级 mise 环境完全隔离；
 * MISE_YES/MISE_NO_ANALYTICS 跳过交互与遥测，避免 CLI 安装时阻塞等待输入
 */
export function getBinaryExecutionEnv(): Record<string, string> {
  const env: Record<string, string> = {
    MISE_DATA_DIR: getMiseDir(),
    MISE_CONFIG_DIR: getMiseConfigDir(),
    MISE_CACHE_DIR: getMiseCacheDir(),
    MISE_STATE_DIR: getMiseStateDir(),
    MISE_SHIMS_DIR: getMiseShimsDir(),
    MISE_YES: '1',
    MISE_NO_ANALYTICS: '1',
    MISE_EXPERIMENTAL: '1',
  };
  // 预创建隔离目录，避免 mise 首启因目录缺失产生额外警告
  for (const [key, dir] of Object.entries(env)) {
    if (key.endsWith('_DIR')) mkdirSync(dir, { recursive: true });
  }
  return env;
}

/**
 * 获取隔离的 HOME/XDG 环境变量（仅用于 mise 安装/管理子进程）
 * mise 安装时若读取用户真实 HOME，可能命中 ~/.npmrc、~/.netrc 等凭证配置；
 * 这里将 HOME/XDG_* 重定向到 mise 数据目录下，防止安装子进程读取用户级配置。
 * Windows 下 aqua 的 Sigstore/TUF 校验从 %LOCALAPPDATA%/%APPDATA% 解析缓存/配置目录，
 * 一并重定向避免校验失败。
 * 注意：仅叠加到 mise 管理子进程环境；运行进程（OpenClaw 等）仍使用用户真实 HOME。
 */
export function getBinaryIsolatedHomeEnv(): Record<string, string> {
  const miseDir = getMiseDir();
  const env: Record<string, string> = {
    HOME: join(miseDir, 'home'),
    XDG_CONFIG_HOME: join(miseDir, 'xdg', 'config'),
    XDG_CACHE_HOME: join(miseDir, 'xdg', 'cache'),
    XDG_STATE_HOME: join(miseDir, 'xdg', 'state'),
  };
  if (process.platform === 'win32') {
    env.LOCALAPPDATA = join(miseDir, 'localappdata');
    env.APPDATA = join(miseDir, 'appdata');
  }
  // 预创建隔离目录，避免 npm/aqua 等子进程首启报目录缺失
  for (const dir of Object.values(env)) {
    mkdirSync(dir, { recursive: true });
  }
  return env;
}

/**
 * 去重 PATH 段
 */
export function dedupePathSegments(pathStr: string): string {
  const segments = pathStr.split(delimiter);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const seg of segments) {
    const normalized = resolve(seg);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(seg);
    }
  }
  return result.join(delimiter);
}

/**
 * 合并二进制搜索目录到现有 PATH
 * @param existingPath - 现有的 PATH 值
 * @returns 合并后的 PATH
 */
export function mergeBinaryExecutionEnv(existingPath: string): string {
  const searchDirs = getBinarySearchDirs();
  const merged = [...searchDirs, existingPath];
  return dedupePathSegments(merged.join(delimiter));
}

/**
 * 获取完整的二进制执行环境（PATH + 自定义环境变量）
 * @returns 环境变量对象
 */
export function getBinaryEnv(): Record<string, string> {
  return {
    PATH: mergeBinaryExecutionEnv(process.env.PATH || ''),
    ...getBinaryExecutionEnv(),
  };
}
