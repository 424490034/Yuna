/**
 * workspaceSearchIndexStore — 文件名倒排候选索引的主进程持久化存储。
 *
 * 快照按「根哈希 + 选项哈希」命名，内容只含相对路径与字符位图，明文绝对根路径不落盘；
 * 文件清单指纹、选项指纹、格式版本任一不符或内容损坏即删除并重建。写入经防抖合并、
 * 临时文件 + 重命名原子替换，查询路径只登记待写任务，不等待磁盘 IO。条目数、单文件
 * 字节数、保存年龄均有上限，超限在 prune 时清理。
 */

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { app } from 'electron';

import { computeSnapshotRootHash } from '../../../aiRuntime/ide/chat/workspaceIndexSnapshotCore';
import {
  SEARCH_INDEX_SNAPSHOT_VERSION,
  type ResolvedWorkspaceSearchIndexOptions,
  type WorkspaceSearchIndexSnapshot,
} from './workspaceSearchIndexCore';

/** 快照目录内保留文件数上限 */
export const MAX_SEARCH_INDEX_SNAPSHOT_FILES = 8;

/** 单个快照文件字节上限（约容纳 5 万条相对路径 + 字符位图） */
export const MAX_SEARCH_INDEX_SNAPSHOT_BYTES = 24 * 1024 * 1024;

/** 快照最长保留时间（毫秒） */
export const MAX_SEARCH_INDEX_SNAPSHOT_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 残留临时文件最长保留时间（毫秒） */
const STALE_TEMP_AGE_MS = 60 * 60 * 1000;

/** 可接受的最大文件数上限（防御畸形快照导致超大位图分配） */
const MAX_REASONABLE_MAX_FILES = 1_000_000;

/** 默认写入防抖窗口（毫秒） */
const DEFAULT_PERSIST_DEBOUNCE_MS = 1500;

/** 快照文件名前缀 */
const FILE_PREFIX = 'si-';

/** 快照文件名后缀 */
const FILE_SUFFIX = '.json';

/** 临时文件标记 */
const TEMP_MARKER = '.tmp-';

/** 文件名哈希截取长度（本机私有目录碰撞概率可忽略） */
const FILE_HASH_LENGTH = 24;

/** 默认快照目录名（位于 userData 下） */
const DEFAULT_STORE_DIR_NAME = 'ide-workspace-search-index';

/** 存储目录环境变量覆盖（便于测试与自定义部署） */
const STORE_DIR_ENV = 'YUNA_SEARCH_INDEX_STORE_DIR';

/** 目录项（readdir 适配产物） */
export interface SearchIndexStoreDirEntry {
  /** 文件名 */
  name: string;
  /** 是否为普通文件 */
  isFile: boolean;
  /** 文件 mtime（毫秒） */
  mtimeMs: number;
  /** 文件字节大小 */
  size: number;
}

/** 存储文件系统适配层（测试注入内存实现） */
export interface SearchIndexStoreIo {
  /** 读取文本文件 */
  readFile(target: string): Promise<string>;
  /** 写入文本文件 */
  writeFile(target: string, data: string): Promise<void>;
  /** 重命名（原子替换） */
  rename(from: string, to: string): Promise<void>;
  /** 删除文件（不存在不应抛出） */
  removeFile(target: string): Promise<void>;
  /** 递归创建目录 */
  mkdir(dir: string): Promise<void>;
  /** 读取目录项（仅普通文件） */
  readdir(dir: string): Promise<SearchIndexStoreDirEntry[]>;
  /** 拼接路径 */
  join(...parts: string[]): string;
}

/** 加载结论 */
export type SearchIndexLoadStatus = 'warm' | 'missing' | 'stale' | 'mismatch' | 'corrupt' | 'oversized';

/** 加载结果 */
export interface SearchIndexLoadResult {
  /** 结论 */
  status: SearchIndexLoadStatus;
  /** 命中快照（仅 warm） */
  snapshot?: WorkspaceSearchIndexSnapshot;
}

/** 加载入参 */
export interface SearchIndexLoadInput {
  /** 工作区根路径（内部哈希化，不落明文） */
  root: string;
  /** 生效选项哈希 */
  optionsHash: string;
  /** 当前文件清单指纹 */
  fingerprint: string;
}

/** 保存入参 */
export interface SearchIndexSaveInput {
  /** 工作区根路径 */
  root: string;
  /** 生效选项哈希 */
  optionsHash: string;
  /** 文件清单指纹 */
  fingerprint: string;
  /** 倒排索引快照 */
  snapshot: WorkspaceSearchIndexSnapshot;
}

/** 异步合并写入任务（指纹与快照延迟到落盘时求值，避免占用查询路径） */
export interface SearchIndexPersistInput {
  /** 工作区根路径 */
  root: string;
  /** 生效选项哈希 */
  optionsHash: string;
  /** 文件清单指纹（或延迟求值） */
  fingerprint: string | (() => string);
  /** 快照提供器（返回 null 跳过本次写入） */
  snapshot: () => WorkspaceSearchIndexSnapshot | null;
}

/** 快照存储契约 */
export interface WorkspaceSearchIndexStore {
  /** 加载并校验快照（失效/损坏/超龄自动删除） */
  load(input: SearchIndexLoadInput): Promise<SearchIndexLoadResult>;
  /** 原子写入快照（超限或失败返回 false） */
  save(input: SearchIndexSaveInput): Promise<boolean>;
  /** 登记异步合并写入（同根同选项只保留最新一次） */
  scheduleSave(input: SearchIndexPersistInput): void;
  /** 立即冲刷全部待写任务 */
  flush(): Promise<void>;
  /** 删除某根下全部快照 */
  removeRoot(root: string): Promise<void>;
  /** 清理过期/超量/超大快照与残留临时文件 */
  prune(now?: number): Promise<void>;
  /** 清空全部快照 */
  clear(): Promise<void>;
}

/** 创建存储选项 */
export interface CreateWorkspaceSearchIndexStoreOptions {
  /** 快照目录 */
  dir: string;
  /** 文件系统适配层 */
  io?: SearchIndexStoreIo;
  /** 当前时间（测试注入） */
  now?: () => number;
  /** 单文件字节上限 */
  maxBytes?: number;
  /** 保留文件数上限 */
  maxEntries?: number;
  /** 快照最长年龄（毫秒） */
  maxAgeMs?: number;
  /** 写入防抖窗口（毫秒） */
  debounceMs?: number;
}

/** 落盘结构（位图以 base64 文本存储） */
interface StoredSearchIndexSnapshot {
  /** 结构版本 */
  schemaVersion: number;
  /** 根哈希 */
  rootHash: string;
  /** 选项哈希 */
  optionsHash: string;
  /** 文件清单指纹 */
  fingerprint: string;
  /** 保存时间戳（毫秒） */
  savedAt: number;
  /** 构建时文件数上限 */
  maxFiles: number;
  /** 文件数 */
  docCount: number;
  /** 相对路径（按位下标排列） */
  paths: string[];
  /** 字符 → base64 位图 */
  postings: Record<string, string>;
  /** 字符 → 文档频率 */
  docFreq: Record<string, number>;
}

/** 判定错误是否为文件不存在 */
function isEnoent(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT';
}

/** 文本哈希（sha256 十六进制） */
function hashText(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** 默认文件系统适配层 */
export const defaultSearchIndexStoreIo: SearchIndexStoreIo = {
  readFile: (target) => fs.promises.readFile(target, 'utf8'),
  writeFile: (target, data) => fs.promises.writeFile(target, data, 'utf8'),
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
    const out: SearchIndexStoreDirEntry[] = [];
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

/** 计算生效选项哈希（选项变化即换文件名，旧快照自然失效） */
export function computeSearchIndexOptionsHash(options: ResolvedWorkspaceSearchIndexOptions): string {
  return hashText(
    [
      String(options.maxFiles),
      String(options.highFrequencyRatio),
      String(options.oversizedRatio),
      String(options.oversizedMinFiles),
      String(options.compactHoleThreshold),
      String(options.compactRatio),
      String(options.rebuildChurnRatio),
    ].join('\u0001'),
  );
}

/** 计算文件清单指纹（顺序敏感：路径顺序即位图位下标映射） */
export function computeSearchIndexFileFingerprint(paths: readonly string[]): string {
  const hash = createHash('sha256');
  hash.update(String(paths.length));
  for (const target of paths) {
    hash.update('\u0001');
    hash.update(target);
  }
  return hash.digest('hex');
}

/** 位图转 base64（按底层字节视图编码，避免按元素截断） */
function encodePostings(words: Uint32Array): string {
  return Buffer.from(words.buffer, words.byteOffset, words.byteLength).toString('base64');
}

/** base64 转位图（按字读取，规避缓冲边界差异） */
function decodePostings(raw: string, wordCount: number): Uint32Array | null {
  let buffer: Buffer;
  try {
    buffer = Buffer.from(raw, 'base64');
  } catch {
    return null;
  }
  if (buffer.length !== wordCount * 4) {
    return null;
  }
  const words = new Uint32Array(wordCount);
  for (let index = 0; index < wordCount; index += 1) {
    words[index] = buffer.readUInt32LE(index * 4);
  }
  return words;
}

/** 校验非负整数 */
function asNonNegativeInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

/** 解析落盘 JSON；结构不合法返回 null（按损坏处理） */
function parseStoredSnapshot(raw: string): StoredSearchIndexSnapshot | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== SEARCH_INDEX_SNAPSHOT_VERSION) {
    return null;
  }
  const rootHash = record.rootHash;
  const optionsHash = record.optionsHash;
  const fingerprint = record.fingerprint;
  if (typeof rootHash !== 'string' || !rootHash || typeof optionsHash !== 'string' || !optionsHash) {
    return null;
  }
  if (typeof fingerprint !== 'string' || !fingerprint) {
    return null;
  }
  const savedAt = asNonNegativeInteger(record.savedAt);
  const maxFiles = asNonNegativeInteger(record.maxFiles);
  const docCount = asNonNegativeInteger(record.docCount);
  if (
    savedAt === null ||
    maxFiles === null ||
    maxFiles <= 0 ||
    maxFiles > MAX_REASONABLE_MAX_FILES ||
    docCount === null ||
    docCount > maxFiles
  ) {
    return null;
  }
  const rawPaths = record.paths;
  if (!Array.isArray(rawPaths) || rawPaths.length !== docCount) {
    return null;
  }
  const paths: string[] = [];
  for (const item of rawPaths) {
    if (typeof item !== 'string' || !item) {
      return null;
    }
    paths.push(item);
  }
  const rawPostings = record.postings;
  const rawDocFreq = record.docFreq;
  if (!rawPostings || typeof rawPostings !== 'object' || Array.isArray(rawPostings)) {
    return null;
  }
  if (!rawDocFreq || typeof rawDocFreq !== 'object' || Array.isArray(rawDocFreq)) {
    return null;
  }
  const postings: Record<string, string> = {};
  for (const [char, encoded] of Object.entries(rawPostings as Record<string, unknown>)) {
    if (char.length !== 1 || typeof encoded !== 'string') {
      return null;
    }
    postings[char] = encoded;
  }
  const docFreq: Record<string, number> = {};
  for (const [char, freq] of Object.entries(rawDocFreq as Record<string, unknown>)) {
    const parsed = asNonNegativeInteger(freq);
    if (char.length !== 1 || parsed === null) {
      return null;
    }
    docFreq[char] = parsed;
  }
  return {
    schemaVersion: SEARCH_INDEX_SNAPSHOT_VERSION,
    rootHash,
    optionsHash,
    fingerprint,
    savedAt,
    maxFiles,
    docCount,
    paths,
    postings,
    docFreq,
  };
}

/** 落盘结构还原为倒排快照（位图长度不符返回 null） */
function toCoreSnapshot(stored: StoredSearchIndexSnapshot): WorkspaceSearchIndexSnapshot | null {
  const wordCount = Math.max(1, Math.ceil(stored.maxFiles / 32));
  const postings: Record<string, Uint32Array> = {};
  for (const [char, encoded] of Object.entries(stored.postings)) {
    const words = decodePostings(encoded, wordCount);
    if (!words) {
      return null;
    }
    postings[char] = words;
  }
  return {
    version: stored.schemaVersion,
    maxFiles: stored.maxFiles,
    paths: stored.paths,
    postings,
    docFreq: stored.docFreq,
  };
}

/** 创建倒排索引持久化存储 */
export function createWorkspaceSearchIndexStore(
  options: CreateWorkspaceSearchIndexStoreOptions,
): WorkspaceSearchIndexStore {
  const io = options.io ?? defaultSearchIndexStoreIo;
  const now = options.now ?? Date.now;
  const maxBytes = options.maxBytes ?? MAX_SEARCH_INDEX_SNAPSHOT_BYTES;
  const maxEntries = options.maxEntries ?? MAX_SEARCH_INDEX_SNAPSHOT_FILES;
  const maxAgeMs = options.maxAgeMs ?? MAX_SEARCH_INDEX_SNAPSHOT_AGE_MS;
  const debounceMs = options.debounceMs ?? DEFAULT_PERSIST_DEBOUNCE_MS;
  let tempCounter = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> | null = null;
  const pending = new Map<string, SearchIndexPersistInput>();

  /** 快照文件路径（文件名只含根/选项哈希） */
  const fileFor = (rootHash: string, optionsHash: string): string =>
    io.join(
      options.dir,
      `${FILE_PREFIX}${rootHash.slice(0, FILE_HASH_LENGTH)}-${optionsHash.slice(0, FILE_HASH_LENGTH)}${FILE_SUFFIX}`,
    );

  /** 静默删除文件 */
  const safeRemove = async (target: string): Promise<void> => {
    try {
      await io.removeFile(target);
    } catch {
      // info 删除失败静默：下一次 prune 会再次尝试
    }
  };

  /** 列举目录内普通文件（目录缺失视为空） */
  const listFiles = async (): Promise<SearchIndexStoreDirEntry[]> => {
    try {
      const entries = await io.readdir(options.dir);
      return entries.filter((entry) => entry.isFile);
    } catch {
      return [];
    }
  };

  /** 判定是否为快照文件名 */
  const isSnapshotFile = (name: string): boolean =>
    name.startsWith(FILE_PREFIX) && name.endsWith(FILE_SUFFIX);

  /** 清理过期/超大/超量快照与残留临时文件 */
  const pruneInternal = async (at: number): Promise<void> => {
    const entries = await listFiles();
    const kept: SearchIndexStoreDirEntry[] = [];
    for (const entry of entries) {
      const target = io.join(options.dir, entry.name);
      if (entry.name.includes(TEMP_MARKER)) {
        if (at - entry.mtimeMs > STALE_TEMP_AGE_MS) {
          await safeRemove(target);
        }
        continue;
      }
      if (!isSnapshotFile(entry.name)) {
        continue;
      }
      if (entry.size > maxBytes || at - entry.mtimeMs > maxAgeMs) {
        await safeRemove(target);
        continue;
      }
      kept.push(entry);
    }
    if (kept.length <= maxEntries) {
      return;
    }
    kept.sort((left, right) => right.mtimeMs - left.mtimeMs);
    for (let index = maxEntries; index < kept.length; index += 1) {
      const entry = kept[index];
      if (entry) {
        await safeRemove(io.join(options.dir, entry.name));
      }
    }
  };

  /** 原子写入单条快照并顺带清理超量文件 */
  const saveSnapshot = async (input: SearchIndexSaveInput): Promise<boolean> => {
    const rootHash = computeSnapshotRootHash(input.root);
    const wordCount = Math.max(1, Math.ceil(input.snapshot.maxFiles / 32));
    const postings: Record<string, string> = {};
    for (const [char, words] of Object.entries(input.snapshot.postings)) {
      if (words.length !== wordCount) {
        return false;
      }
      postings[char] = encodePostings(words);
    }
    const stored: StoredSearchIndexSnapshot = {
      schemaVersion: SEARCH_INDEX_SNAPSHOT_VERSION,
      rootHash,
      optionsHash: input.optionsHash,
      fingerprint: input.fingerprint,
      savedAt: now(),
      maxFiles: input.snapshot.maxFiles,
      docCount: input.snapshot.paths.length,
      paths: input.snapshot.paths.slice(),
      postings,
      docFreq: { ...input.snapshot.docFreq },
    };
    let raw: string;
    try {
      raw = JSON.stringify(stored);
    } catch {
      return false;
    }
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
      return false;
    }
    const file = fileFor(rootHash, input.optionsHash);
    tempCounter += 1;
    const temp = `${file}${TEMP_MARKER}${process.pid}-${tempCounter}`;
    try {
      await io.mkdir(options.dir);
      await io.writeFile(temp, raw);
      await io.rename(temp, file);
    } catch {
      await safeRemove(temp);
      return false;
    }
    await pruneInternal(now());
    return true;
  };

  /** 执行一批待写任务（同键已合并为最新值） */
  const runBatch = async (batch: SearchIndexPersistInput[]): Promise<void> => {
    for (const item of batch) {
      try {
        const fingerprint = typeof item.fingerprint === 'function' ? item.fingerprint() : item.fingerprint;
        const snapshot = item.snapshot();
        if (!snapshot) {
          continue;
        }
        await saveSnapshot({ root: item.root, optionsHash: item.optionsHash, fingerprint, snapshot });
      } catch {
        // info 单条写失败不影响其他根，下一次变更会再次调度
      }
    }
  };

  /** 取走当前待写任务并串行写入；期间新任务留待下一次冲刷 */
  const drainOnce = async (): Promise<void> => {
    if (writing) {
      await writing;
    }
    if (pending.size === 0) {
      return;
    }
    const batch = [...pending.values()];
    pending.clear();
    const task = runBatch(batch);
    writing = task;
    try {
      await task;
    } finally {
      writing = null;
    }
  };

  /** 安排防抖冲刷 */
  const armTimer = (): void => {
    if (timer !== null || pending.size === 0) {
      return;
    }
    timer = setTimeout(() => {
      timer = null;
      void drainOnce().finally(() => {
        armTimer();
      });
    }, debounceMs);
    const handle = timer as unknown as { unref?: () => void };
    handle.unref?.();
  };

  return {
    async load(input) {
      const rootHash = computeSnapshotRootHash(input.root);
      const file = fileFor(rootHash, input.optionsHash);
      let raw: string;
      try {
        raw = await io.readFile(file);
      } catch {
        return { status: 'missing' };
      }
      if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
        await safeRemove(file);
        return { status: 'oversized' };
      }
      const stored = parseStoredSnapshot(raw);
      if (!stored) {
        await safeRemove(file);
        return { status: 'corrupt' };
      }
      if (stored.rootHash !== rootHash || stored.optionsHash !== input.optionsHash) {
        await safeRemove(file);
        return { status: 'mismatch' };
      }
      if (now() - stored.savedAt > maxAgeMs) {
        await safeRemove(file);
        return { status: 'stale' };
      }
      if (stored.fingerprint !== input.fingerprint) {
        await safeRemove(file);
        return { status: 'mismatch' };
      }
      const snapshot = toCoreSnapshot(stored);
      if (!snapshot) {
        await safeRemove(file);
        return { status: 'corrupt' };
      }
      return { status: 'warm', snapshot };
    },

    save: saveSnapshot,

    scheduleSave(input) {
      const key = `${computeSnapshotRootHash(input.root)}\u0000${input.optionsHash}`;
      pending.set(key, input);
      armTimer();
    },

    async flush() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      while (pending.size > 0) {
        await drainOnce();
      }
      if (writing) {
        await writing;
      }
    },

    async removeRoot(root) {
      const prefix = `${FILE_PREFIX}${computeSnapshotRootHash(root).slice(0, FILE_HASH_LENGTH)}-`;
      const entries = await listFiles();
      for (const entry of entries) {
        if (entry.name.startsWith(prefix)) {
          await safeRemove(io.join(options.dir, entry.name));
        }
      }
    },

    async prune(at) {
      await pruneInternal(at ?? now());
    },

    async clear() {
      const entries = await listFiles();
      for (const entry of entries) {
        if (isSnapshotFile(entry.name) || entry.name.includes(TEMP_MARKER)) {
          await safeRemove(io.join(options.dir, entry.name));
        }
      }
    },
  };
}

/** 解析默认快照目录（环境变量优先；Electron 不可用时返回 null） */
export function resolveDefaultSearchIndexStoreDir(): string | null {
  const override = process.env[STORE_DIR_ENV];
  if (override && override.trim()) {
    return override;
  }
  try {
    const userData = app.getPath('userData');
    return path.join(userData, DEFAULT_STORE_DIR_NAME);
  } catch {
    return null;
  }
}

/** 创建默认快照存储（目录不可用时返回 null，调用方退化为纯内存索引） */
export function createDefaultWorkspaceSearchIndexStore(): WorkspaceSearchIndexStore | null {
  const dir = resolveDefaultSearchIndexStoreDir();
  if (!dir) {
    return null;
  }
  return createWorkspaceSearchIndexStore({ dir });
}
