// info FFmpeg/ffprobe 运行时解析器
// info 优先级：环境变量 → Filee 转换内核引擎目录 → 历史内置二进制（若仍存在）→ 系统 PATH → 常见安装目录
// info 目的：不再随安装包分发 video.exe/ffprobe.exe，复用用户在 IDE 设置「工具 → 转换内核」安装的 ffmpeg 引擎
// info 注意：本模块会被 worker/fork 顶层导入，禁止依赖 electron app 主进程才有的能力

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { MERGE_CONFIG_TOOL_PATH, MERGE_CONFIG_TOOL_FFPROBE_PATH } from '../../config/config';

/** 二进制来源 */
export type FfmpegBinarySource =
  | 'env'
  | 'local-model'
  | 'filee-engine'
  | 'bundled-asset'
  | 'system-path'
  | 'none';

/** 解析结果 */
export interface FfmpegRuntime {
  /** ffmpeg 可执行文件绝对路径（未找到为 null） */
  ffmpegPath: string | null;
  /** ffprobe 可执行文件绝对路径（未找到为 null） */
  ffprobePath: string | null;
  /** ffmpeg 是否可用 */
  available: boolean;
  /** ffmpeg 来源 */
  source: FfmpegBinarySource;
}

/** 平台可执行文件名（含无扩展名兜底，兼容用户自装） */
const FFMPEG_NAMES = process.platform === 'win32' ? ['ffmpeg.exe', 'ffmpeg'] : ['ffmpeg', 'ffmpeg.exe'];
/** ffprobe 可执行文件名 */
const FFPROBE_NAMES = process.platform === 'win32' ? ['ffprobe.exe', 'ffprobe'] : ['ffprobe', 'ffprobe.exe'];
/** Filee 引擎目录内递归查找深度上限 */
const MAX_SEARCH_DEPTH = 4;

/** 是否为存在的文件 */
function isExistingFile(candidate: string | undefined | null): candidate is string {
  if (!candidate) {
    return false;
  }
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

/** 读取环境变量中的二进制路径（仅当文件存在） */
function readEnvBinary(keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = process.env[key];
    if (isExistingFile(value)) {
      return value;
    }
  }
  return null;
}

/** 在指定根目录下广度优先查找目标二进制（限制深度，容忍任意引擎内布局） */
function findBinaryUnder(root: string, names: readonly string[]): string | null {
  if (!fs.existsSync(root)) {
    return null;
  }
  const wanted = new Set(names.map((name) => name.toLowerCase()));
  const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  while (queue.length > 0) {
    const current = queue.shift()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isFile() && wanted.has(entry.name.toLowerCase())) {
        return path.join(current.dir, entry.name);
      }
    }
    if (current.depth >= MAX_SEARCH_DEPTH) {
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        queue.push({ dir: path.join(current.dir, entry.name), depth: current.depth + 1 });
      }
    }
  }
  return null;
}

/**
 * Filee 引擎目录（与 filee/paths.ts getFileeEngineDir 同口径）
 * info 此处独立实现而不导入 filee/paths，避免把 electron 依赖带进 worker/fork 顶层
 */
function resolveFileeEngineDir(): string {
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'Filee', 'engines');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Filee', 'engines');
  }
  const dataHome = process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share');
  return path.join(dataHome, 'Filee', 'engines');
}

/** Filee 已安装 ffmpeg 引擎下的二进制（未安装返回 null） */
function resolveFileeEngineBinary(names: readonly string[]): string | null {
  const engineRoot = path.join(resolveFileeEngineDir(), 'ffmpeg');
  return findBinaryUnder(engineRoot, names);
}

/** 本地模型 FFmpeg 根目录（由主进程登记；worker/fork 未登记时为 null） */
let localModelFfmpegRoot: string | null = null;

/**
 * 登记本地模型 FFmpeg 根目录（主进程启动时调用）
 * @param root 根目录；null 表示未启用
 */
export function setLocalModelFfmpegRoot(root: string | null): void {
  localModelFfmpegRoot = root;
}

/** 本地模型下载的 FFmpeg 二进制（未安装返回 null） */
function resolveLocalModelBinary(names: readonly string[]): string | null {
  if (!localModelFfmpegRoot) {
    return null;
  }
  return findBinaryUnder(localModelFfmpegRoot, names);
}

/** 系统 PATH 中查找二进制 */
function resolveFromSystemPath(names: readonly string[]): string | null {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isExistingFile(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

/** 常见安装目录候选 */
function resolveFromCommonDirs(names: readonly string[]): string | null {
  const candidates: string[] = [];
  if (process.platform === 'win32') {
    const programFiles = process.env['ProgramFiles'] ?? 'C:\\Program Files';
    const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
    const userProfile = process.env.USERPROFILE ?? os.homedir();
    candidates.push(
      'C:\\ffmpeg\\bin',
      path.join(programFiles, 'ffmpeg', 'bin'),
      path.join(localAppData, 'Microsoft', 'WinGet', 'Links'),
      path.join(userProfile, 'scoop', 'shims'),
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin');
  } else {
    candidates.push('/usr/bin', '/usr/local/bin', '/snap/bin');
  }
  for (const dir of candidates) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isExistingFile(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

/** 解析 ffmpeg 二进制与来源（按优先级） */
function resolveFfmpeg(): { path: string | null; source: FfmpegBinarySource } {
  const fromEnv = readEnvBinary(['YUNA_FFMPEG_PATH', 'FFMPEG_PATH']);
  if (fromEnv) {
    return { path: fromEnv, source: 'env' };
  }
  const fromLocalModel = resolveLocalModelBinary(FFMPEG_NAMES);
  if (fromLocalModel) {
    return { path: fromLocalModel, source: 'local-model' };
  }
  const fromFilee = resolveFileeEngineBinary(FFMPEG_NAMES);
  if (fromFilee) {
    return { path: fromFilee, source: 'filee-engine' };
  }
  if (isExistingFile(MERGE_CONFIG_TOOL_PATH)) {
    return { path: MERGE_CONFIG_TOOL_PATH, source: 'bundled-asset' };
  }
  const fromPath = resolveFromSystemPath(FFMPEG_NAMES) ?? resolveFromCommonDirs(FFMPEG_NAMES);
  if (fromPath) {
    return { path: fromPath, source: 'system-path' };
  }
  return { path: null, source: 'none' };
}

/** 解析 ffprobe 二进制（按与 ffmpeg 相同的优先级顺序探测，避免两者版本错配） */
function resolveFfprobe(): { path: string | null; source: FfmpegBinarySource } {
  const fromEnv = readEnvBinary(['YUNA_FFPROBE_PATH', 'FFPROBE_PATH']);
  if (fromEnv) {
    return { path: fromEnv, source: 'env' };
  }
  const fromLocalModel = resolveLocalModelBinary(FFPROBE_NAMES);
  if (fromLocalModel) {
    return { path: fromLocalModel, source: 'local-model' };
  }
  const fromFilee = resolveFileeEngineBinary(FFPROBE_NAMES);
  if (fromFilee) {
    return { path: fromFilee, source: 'filee-engine' };
  }
  if (isExistingFile(MERGE_CONFIG_TOOL_FFPROBE_PATH)) {
    return { path: MERGE_CONFIG_TOOL_FFPROBE_PATH, source: 'bundled-asset' };
  }
  const fromPath = resolveFromSystemPath(FFPROBE_NAMES) ?? resolveFromCommonDirs(FFPROBE_NAMES);
  if (fromPath) {
    return { path: fromPath, source: 'system-path' };
  }
  return { path: null, source: 'none' };
}

/** 解析 FFmpeg 运行时（每次调用即时探测，支持安装引擎后无需重启） */
export function resolveFfmpegRuntime(): FfmpegRuntime {
  const ffmpeg = resolveFfmpeg();
  const ffprobe = resolveFfprobe();
  return {
    ffmpegPath: ffmpeg.path,
    ffprobePath: ffprobe.path,
    available: ffmpeg.path !== null,
    source: ffmpeg.path ? ffmpeg.source : ffprobe.source,
  };
}

/** 取 ffmpeg 可执行路径（未找到回落裸命令名，交由系统 PATH 解析） */
export function getFfmpegBinaryPath(): string {
  return resolveFfmpegRuntime().ffmpegPath ?? 'ffmpeg';
}

/** 取 ffprobe 可执行路径（未找到回落裸命令名，交由系统 PATH 解析） */
export function getFfprobeBinaryPath(): string {
  return resolveFfmpegRuntime().ffprobePath ?? 'ffprobe';
}
