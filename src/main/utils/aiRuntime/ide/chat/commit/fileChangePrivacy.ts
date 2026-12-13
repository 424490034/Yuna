/**
 * 文件变更采集隐私边界：按路径位置排除敏感目录，不依赖文件名规则。
 * 供编辑日志在读取快照与落记录前判定是否私有；起始工作区之外的普通文本编辑仍可记录。
 */

import { app } from 'electron';
import * as os from 'node:os';
import path from 'node:path';

/** 隐私根集合（均为归一化后的绝对路径） */
export interface FileChangePrivacyRoots {
  /** 始终私有（凭据/临时/会话/日志），其下全部排除，且不可被托管根例外 */
  readonly privatePaths: readonly string[];
  /** 应用管理状态根（会话/产物/守护进程），严格嵌套的托管根例外 */
  readonly stateRoots: readonly string[];
  /** 允许位于状态根内部的托管工作根 */
  readonly workRoots: readonly string[];
}

/** 隐私根构造选项（测试注入路径，避免依赖运行环境） */
export interface FileChangePrivacyOptions {
  /** 应用 userData 目录 */
  userDataDir?: string;
  /** 应用日志目录 */
  logsDir?: string;
  /** 用户主目录 */
  homeDir?: string;
  /** 系统临时目录 */
  tmpDir?: string;
  /** 托管工作根（状态根内例外） */
  managedRoots?: readonly string[];
  /** 环境变量（凭据目录覆盖） */
  env?: NodeJS.ProcessEnv;
  /** 平台（大小写折叠口径） */
  platform?: NodeJS.Platform;
}

/** 内置私有目录名：按路径层级匹配（目录位置），非文件名后缀规则 */
const BUILTIN_PRIVATE_DIRS: ReadonlySet<string> = new Set([
  '.git',
  '.jj',
  '.ssh',
  '.gnupg',
  '.aws',
  '.azure',
  '.kube',
  '__pycache__',
  'node_modules',
  'site-packages',
  'dist-packages',
]);

/** 是否折叠大小写比较 */
function foldsCase(platform: NodeJS.Platform): boolean {
  return platform === 'win32' || platform === 'darwin';
}

/** 归一化路径用于比较：绝对化、统一分隔符、去尾斜杠、按平台折叠大小写 */
function foldPath(value: string, platform: NodeJS.Platform): string {
  const resolved = path.resolve(value).replace(/\\/g, '/');
  const trimmed = resolved.length > 1 ? resolved.replace(/\/+$/, '') : resolved;
  return foldsCase(platform) ? trimmed.toLowerCase() : trimmed;
}

/** 判断子路径是否位于根路径之内（含相等） */
function isWithin(child: string, root: string): boolean {
  return child === root || child.startsWith(`${root}/`);
}

/** 路径层级中是否含内置私有目录 */
function hasBuiltinPrivateDir(normalized: string): boolean {
  for (const part of normalized.split('/')) {
    if (BUILTIN_PRIVATE_DIRS.has(part)) {
      return true;
    }
  }
  return false;
}

/** 读取 Electron 应用路径；非 Electron 环境或异常时返回 undefined */
function safeAppPath(key: 'userData' | 'logs'): string | undefined {
  try {
    return app.getPath(key);
  } catch {
    return undefined;
  }
}

/** 按路径分隔符拆分多值环境变量并去空 */
function splitEnvPaths(value: string | undefined): string[] {
  if (!value) return [];
  return value.split(path.delimiter).filter((entry) => entry.trim().length > 0);
}

/** 归一并去重路径集合 */
function foldAll(values: readonly string[], platform: NodeJS.Platform): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!value) continue;
    const folded = foldPath(value, platform);
    if (!seen.has(folded)) {
      seen.add(folded);
      out.push(folded);
    }
  }
  return out;
}

/**
 * 构建文件变更隐私根。
 * 敏感目录按位置收集：应用状态/日志/临时、用户凭据目录、托管根。
 */
export function getFileChangePrivacy(options: FileChangePrivacyOptions = {}): FileChangePrivacyRoots {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const home = options.homeDir ?? os.homedir();
  const privatePaths: string[] = [];
  const stateRoots: string[] = [];
  const workRoots: string[] = [];

  // info 应用状态与日志：会话/产物/守护进程/编辑日志都位于其中
  const userDataDir = options.userDataDir ?? safeAppPath('userData');
  const logsDir = options.logsDir ?? safeAppPath('logs');
  if (userDataDir) stateRoots.push(userDataDir);
  if (logsDir) stateRoots.push(logsDir);
  // info 系统临时目录始终私有，即使托管根位于其内部也不放行
  privatePaths.push(options.tmpDir ?? os.tmpdir());

  // info 用户凭据目录：按目录位置整体排除
  for (const dir of [
    '.ssh',
    '.aws',
    '.gnupg',
    '.azure',
    '.kube',
    '.docker',
    '.config/gh',
    '.config/glab-cli',
    '.config/gcloud',
    '.config/containers',
  ]) {
    privatePaths.push(path.join(home, dir));
  }
  // info 环境变量覆盖的凭据目录/文件
  for (const value of [
    env.GNUPGHOME,
    env.AZURE_CONFIG_DIR,
    env.CLOUDSDK_CONFIG,
    env.GH_CONFIG_DIR,
    env.GLAB_CONFIG_DIR,
    env.PASSWORD_STORE_DIR,
  ]) {
    if (value) privatePaths.push(value);
  }
  privatePaths.push(...splitEnvPaths(env.KUBECONFIG));

  // info 托管工作根：可位于状态根内部，作为例外放行
  for (const root of options.managedRoots ?? []) {
    if (root) workRoots.push(root);
  }

  return {
    privatePaths: foldAll(privatePaths, platform),
    stateRoots: foldAll(stateRoots, platform),
    workRoots: foldAll(workRoots, platform),
  };
}

/**
 * 判定一个文件路径是否落在隐私边界内。
 * 私有路径与内置私有目录优先；状态根下仅严格嵌套的托管根放行。
 */
export function isPrivateFileChangePath(
  filePath: string,
  roots: FileChangePrivacyRoots,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (!filePath) return false;
  const target = foldPath(filePath, platform);
  if (hasBuiltinPrivateDir(target)) return true;
  if (roots.privatePaths.some((root) => isWithin(target, foldPath(root, platform)))) return true;
  const inState = roots.stateRoots.some((root) => isWithin(target, foldPath(root, platform)));
  if (!inState) return false;
  // info 状态根内默认私有，托管工作根严格嵌套时放行
  const inWork = roots.workRoots.some((root) => isWithin(target, foldPath(root, platform)));
  return !inWork;
}
