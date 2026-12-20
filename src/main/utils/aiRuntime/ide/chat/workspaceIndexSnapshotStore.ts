/**
 * workspaceIndexSnapshotStore — 工作区文件索引快照落盘存储（主进程 IO）。
 *
 * 快照文件按「根哈希 + 选项哈希」命名，互相独立；写入走临时文件 + 重命名原子替换。
 * 损坏、陈旧、超限快照在读取或清理时直接删除，任何 IO 失败都静默降级为「无热快照」，
 * 不影响索引可用性。文件名不含明文绝对路径，可安全用于主进程私有数据目录。
 */

import fs from 'node:fs';
import path from 'node:path';

import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';

import { app } from 'electron';

import {
  MAX_SNAPSHOT_BYTES,
  MAX_SNAPSHOT_ENTRIES,
  buildSnapshotOptionsSignature,
  computeSnapshotOptionsHash,
  computeSnapshotRootHash,
  evaluateSnapshotForWarm,
  parseWorkspaceIndexSnapshot,
  serializeWorkspaceIndexSnapshot,
  type SnapshotDirMtime,
  type SnapshotWalkOptionsLike,
  type WorkspaceIndexSnapshot,
} from './workspaceIndexSnapshotCore';

/** 快照目录内保留文件上限 */
const MAX_SNAPSHOT_FILES = 32;

/** 快照文件最长保留时间（毫秒） */
const MAX_SNAPSHOT_FILE_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** 残留临时文件最长保留时间（毫秒） */
const STALE_TEMP_AGE_MS = 60 * 60 * 1000;

/** 快照文件名前缀 */
const FILE_PREFIX = 'wi-';

/** 快照文件名后缀 */
const FILE_SUFFIX = '.json';

/** 临时文件标记 */
const TEMP_MARKER = '.tmp-';

/** 文件名哈希截取长度（64 位碰撞概率在本机私有目录可忽略） */
const FILE_HASH_LENGTH = 24;

/** 默认快照目录名（位于 userData 下） */
const DEFAULT_SNAPSHOT_DIR_NAME = 'ide-workspace-index';

/** 目录项（readdir 适配产物） */
export interface SnapshotDirEntry {
  /** 文件名 */
  name: string;
  /** 是否为普通文件 */
  isFile: boolean;
  /** 文件 mtime（毫秒） */
  mtimeMs: number;
  /** 文件字节大小 */
  size: number;
}

/** 快照存储文件系统适配层（测试注入内存实现） */
export interface SnapshotIo {
  /** 读取文本文件 */
  readFile(target: string): Promise<string>;
  /** 写入文本文件 */
  writeFile(target: string, data: string): Promise<void>;
  /** 原子写文本文件（默认实现走跨平台原子替换） */
  writeAtomic?(target: string, data: string): Promise<void>;
  /** 重命名（原子替换） */
  rename(from: string, to: string): Promise<void>;
  /** 删除文件（不存在不应抛出） */
  removeFile(target: string): Promise<void>;
  /** 递归创建目录 */
  mkdir(dir: string): Promise<void>;
  /** 读取目录项（仅普通文件） */
  readdir(dir: string): Promise<SnapshotDirEntry[]>;
  /** 拼接路径 */
  join(...parts: string[]): string;
}

/** 加载期望（用于校验快照归属与新鲜度） */
export interface SnapshotLoadExpectation {
  /** 工作区根路径 */
  root: string;
  /** 遍历选项 */
  options: SnapshotWalkOptionsLike;
  /** 当前根目录 mtime（毫秒） */
  rootMtimeMs: number;
  /** 读取深层目录 mtime（相对路径；返回 null 表示目录缺失/不可读） */
  dirStat?: (rel: string) => Promise<number | null>;
  /** 当前时间（测试可注入） */
  now?: number;
}

/** 加载结论 */
export type SnapshotLoadStatus = 'warm' | 'missing' | 'stale' | 'corrupt' | 'mismatch';

/** 加载结果 */
export interface SnapshotLoadResult {
  /** 结论 */
  status: SnapshotLoadStatus;
  /** 命中快照（仅 warm） */
  snapshot?: WorkspaceIndexSnapshot;
}

/** 快照存储契约 */
export interface WorkspaceIndexSnapshotStore {
  /** 校验并加载热快照（损坏/陈旧/不匹配自动清理） */
  load(expectation: SnapshotLoadExpectation): Promise<SnapshotLoadResult>;
  /** 原子写入快照（超限或失败返回 false） */
  save(snapshot: WorkspaceIndexSnapshot): Promise<boolean>;
  /** 删除某根 + 选项的快照 */
  remove(root: string, options: SnapshotWalkOptionsLike): Promise<void>;
  /** 删除某根下全部选项快照 */
  removeRoot(root: string): Promise<void>;
  /** 清空全部快照 */
  clear(): Promise<void>;
  /** 清理过期/超量快照与残留临时文件 */
  prune(now?: number): Promise<void>;
}

/** 判定错误是否为文件不存在 */
function isEnoent(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT';
}

/** 默认文件系统适配层 */
export const defaultSnapshotIo: SnapshotIo = {
  readFile: (target) => fs.promises.readFile(target, 'utf8'),
  writeFile: (target, data) => fs.promises.writeFile(target, data, 'utf8'),
  writeAtomic: (target, data) => writeFileAtomic(target, data, { mode: 0o600, dirMode: 0o700 }),
  rename: (from, to) => fs.promises.rename(from, to),
  removeFile: async (target) => {
    try {
      await fs.promises.unlink(target);
    } catch (error: unknown) {
      if (!isEnoent(error)) {
        throw error;
      }
    }
  },
  mkdir: async (dir) => {
    await fs.promises.mkdir(dir, { recursive: true });
  },
  readdir: async (dir) => {
    const dirents = await fs.promises.readdir(dir, { withFileTypes: true });
    const out: SnapshotDirEntry[] = [];
    for (const dirent of dirents) {
      if (!dirent.isFile()) {
        continue;
      }
      try {
        const stat = await fs.promises.stat(path.join(dir, dirent.name));
        out.push({ name: dirent.name, isFile: true, mtimeMs: stat.mtimeMs, size: stat.size });
      } catch {
        // info 读取竞态忽略：文件刚被清理时跳过
      }
    }
    return out;
  },
  join: (...parts) => path.join(...parts),
};

/** 判定是否为快照文件名 */
function isSnapshotFileName(name: string): boolean {
  return name.startsWith(FILE_PREFIX) && name.endsWith(FILE_SUFFIX);
}

/** 创建快照存储 */
export function createWorkspaceIndexSnapshotStore(options: {
  /** 快照目录 */
  dir: string;
  /** 文件系统适配层 */
  io?: SnapshotIo;
  /** 当前时间（测试注入） */
  now?: () => number;
  /** warm 最大年龄（毫秒） */
  maxWarmAgeMs?: number;
}): WorkspaceIndexSnapshotStore {
  const io = options.io ?? defaultSnapshotIo;
  const now = options.now ?? Date.now;
  let tempCounter = 0;

  /** 快照文件路径（文件名只含哈希） */
  const fileFor = (rootHash: string, optionsHash: string): string =>
    io.join(
      options.dir,
      `${FILE_PREFIX}${rootHash.slice(0, FILE_HASH_LENGTH)}-${optionsHash.slice(0, FILE_HASH_LENGTH)}${FILE_SUFFIX}`,
    );

  /** 解析期望的根/选项哈希 */
  const resolveExpectation = (
    expectation: SnapshotLoadExpectation,
  ): { rootHash: string; optionsHash: string; file: string } => {
    const rootHash = computeSnapshotRootHash(expectation.root);
    const optionsHash = computeSnapshotOptionsHash(buildSnapshotOptionsSignature(expectation.options));
    return { rootHash, optionsHash, file: fileFor(rootHash, optionsHash) };
  };

  /** 静默删除文件 */
  const safeRemove = async (target: string): Promise<void> => {
    try {
      await io.removeFile(target);
    } catch {
      // info 删除失败静默：下一次清理会再次尝试
    }
  };

  /** 列举目录内快照文件（目录缺失视为空） */
  const listSnapshotFiles = async (): Promise<SnapshotDirEntry[]> => {
    let entries: SnapshotDirEntry[];
    try {
      entries = await io.readdir(options.dir);
    } catch {
      return [];
    }
    return entries.filter((entry) => entry.isFile);
  };

  return {
    async load(expectation) {
      const { rootHash, optionsHash, file } = resolveExpectation(expectation);
      let raw: string;
      try {
        raw = await io.readFile(file);
      } catch {
        return { status: 'missing' };
      }
      const snapshot = parseWorkspaceIndexSnapshot(raw);
      if (!snapshot) {
        await safeRemove(file);
        return { status: 'corrupt' };
      }
      // info 深层目录 mtime 由调用方按需采集；任一目录缺失/不可读视为结构变化
      let currentDirMtimes: SnapshotDirMtime[] | undefined;
      if (snapshot.dirMtimes.length > 0 && expectation.dirStat) {
        const statDir = expectation.dirStat;
        const results = await Promise.all(
          snapshot.dirMtimes.map(async (dir) => {
            try {
              const mtimeMs = await statDir(dir.rel);
              return mtimeMs === null ? null : { rel: dir.rel, mtimeMs };
            } catch {
              return null;
            }
          }),
        );
        if (results.some((item) => item === null)) {
          await safeRemove(file);
          return { status: 'mismatch' };
        }
        currentDirMtimes = results.filter((item): item is SnapshotDirMtime => item !== null);
      }
      const verdict = evaluateSnapshotForWarm({
        snapshot,
        rootHash,
        optionsHash,
        rootMtimeMs: expectation.rootMtimeMs,
        currentDirMtimes,
        now: expectation.now ?? now(),
        maxAgeMs: options.maxWarmAgeMs,
      });
      if (verdict === 'mismatch') {
        await safeRemove(file);
        return { status: 'mismatch' };
      }
      if (verdict === 'stale') {
        await safeRemove(file);
        return { status: 'stale' };
      }
      return { status: 'warm', snapshot };
    },

    async save(snapshot) {
      if (snapshot.entries.length > MAX_SNAPSHOT_ENTRIES) {
        return false;
      }
      let raw: string;
      try {
        raw = serializeWorkspaceIndexSnapshot(snapshot);
      } catch {
        return false;
      }
      if (Buffer.byteLength(raw, 'utf8') > MAX_SNAPSHOT_BYTES) {
        return false;
      }
      const file = fileFor(snapshot.rootHash, snapshot.optionsHash);
      try {
        await io.mkdir(options.dir);
        if (io.writeAtomic) {
          await io.writeAtomic(file, raw);
          return true;
        }
        tempCounter += 1;
        const temp = `${file}${TEMP_MARKER}${process.pid}-${tempCounter}`;
        try {
          await io.writeFile(temp, raw);
          await io.rename(temp, file);
          return true;
        } catch {
          await safeRemove(temp);
          return false;
        }
      } catch {
        return false;
      }
    },

    async remove(root, walkOptions) {
      const { file } = resolveExpectation({ root, options: walkOptions, rootMtimeMs: 0 });
      await safeRemove(file);
    },

    async removeRoot(root) {
      const prefix = `${FILE_PREFIX}${computeSnapshotRootHash(root).slice(0, FILE_HASH_LENGTH)}-`;
      const entries = await listSnapshotFiles();
      for (const entry of entries) {
        if (entry.name.startsWith(prefix)) {
          await safeRemove(io.join(options.dir, entry.name));
        }
      }
    },

    async clear() {
      const entries = await listSnapshotFiles();
      for (const entry of entries) {
        if (isSnapshotFileName(entry.name) || entry.name.includes(TEMP_MARKER)) {
          await safeRemove(io.join(options.dir, entry.name));
        }
      }
    },

    async prune(at) {
      const current = at ?? now();
      const entries = await listSnapshotFiles();
      const kept: SnapshotDirEntry[] = [];
      for (const entry of entries) {
        if (entry.name.includes(TEMP_MARKER)) {
          // info 残留临时文件超过窗口即清理
          if (current - entry.mtimeMs > STALE_TEMP_AGE_MS) {
            await safeRemove(io.join(options.dir, entry.name));
          }
          continue;
        }
        if (!isSnapshotFileName(entry.name)) {
          continue;
        }
        if (entry.size > MAX_SNAPSHOT_BYTES || current - entry.mtimeMs > MAX_SNAPSHOT_FILE_AGE_MS) {
          await safeRemove(io.join(options.dir, entry.name));
          continue;
        }
        kept.push(entry);
      }
      if (kept.length <= MAX_SNAPSHOT_FILES) {
        return;
      }
      kept.sort((left, right) => left.mtimeMs - right.mtimeMs);
      const overflow = kept.length - MAX_SNAPSHOT_FILES;
      for (let index = 0; index < overflow; index += 1) {
        const entry = kept[index];
        if (entry) {
          await safeRemove(io.join(options.dir, entry.name));
        }
      }
    },
  };
}

/** 解析默认快照目录（Electron 不可用时返回 null） */
export function resolveDefaultSnapshotDir(): string | null {
  try {
    const userData = app.getPath('userData');
    return path.join(userData, DEFAULT_SNAPSHOT_DIR_NAME);
  } catch {
    return null;
  }
}

/** 创建默认快照存储（目录不可用时返回 null，调用方退化为无持久化） */
export function createDefaultWorkspaceIndexSnapshotStore(): WorkspaceIndexSnapshotStore | null {
  const dir = resolveDefaultSnapshotDir();
  if (!dir) {
    return null;
  }
  return createWorkspaceIndexSnapshotStore({ dir });
}
