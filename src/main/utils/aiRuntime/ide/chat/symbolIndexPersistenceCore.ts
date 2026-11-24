/**
 * symbolIndexPersistenceCore — 符号索引磁盘持久化（根键哈希 + 指纹/版本校验）。
 * 按根规范化键拆分文件，启动或首次查询时 warm 加载；损坏/版本不符/超龄丢弃重建；
 * 条目数、单文件字节数与文件年龄均有界，写入异步合并并原子替换；IO 不可用回退内存。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DEFAULT_MAX_SYMBOL_FILES,
  createSymbolIndexStore,
  resolveSymbolFileLimit,
  type SymbolFileEntry,
  type SymbolIndexStore,
} from './symbolIndexCore';
import { isValidSymbolFileEntry } from './symbolIndexIncrementalCore';

/** 持久化格式版本（条目结构变化时递增，旧文件整体丢弃重建） */
export const SYMBOL_INDEX_PERSIST_VERSION = 1;

/** 符号索引持久化目录名（位于主进程 userData 下） */
export const SYMBOL_INDEX_PERSIST_DIRNAME = 'symbol-index';

/** 单根持久化文件默认字节上限（超出丢弃最旧条目，仍超则放弃落盘） */
export const DEFAULT_SYMBOL_INDEX_MAX_PERSIST_BYTES = 8 * 1024 * 1024;

/** 持久化文件默认最长保留年龄（毫秒，超龄不再 warm 并删除） */
export const DEFAULT_SYMBOL_INDEX_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 持久化根文件默认数量上限（超出按修改时间淘汰最旧文件） */
export const DEFAULT_SYMBOL_INDEX_MAX_ROOTS = 32;

/** 持久化 IO 抽象（默认由 node:fs 实现，测试可注入内存实现） */
export type SymbolIndexPersistenceIo = {
  /** 读取文本文件 */
  readFile(target: string): Promise<string>;
  /** 覆盖写入文本文件 */
  writeFile(target: string, data: string): Promise<void>;
  /** 原子替换文件 */
  rename(from: string, to: string): Promise<void>;
  /** 删除文件（不存在视为成功） */
  remove(target: string): Promise<void>;
  /** 列出目录直属子项名（目录不存在返回空） */
  listDir(dir: string): Promise<string[]>;
  /** 读取文件/目录 stat */
  stat(target: string): Promise<{ mtimeMs: number; size: number }>;
  /** 递归创建目录 */
  mkdirp(dir: string): Promise<void>;
};

/** 持久化配置 */
export type SymbolIndexPersistenceOptions = {
  /** 持久化根目录（调用方拼好 userData 子目录） */
  baseDir: string;
  /** 持久化 IO 实现 */
  io: SymbolIndexPersistenceIo;
  /** 单根条目上限（缺省 DEFAULT_MAX_SYMBOL_FILES，与内存容量一致） */
  maxFiles?: number;
  /** 单根持久化文件字节上限 */
  maxPersistBytes?: number;
  /** 持久化文件最长年龄 */
  maxAgeMs?: number;
  /** 持久化文件数量上限 */
  maxRoots?: number;
  /** 当前时间（测试可注入） */
  now?: () => number;
  /** 非致命错误回调（读取/写入/删除失败） */
  onError?: (error: unknown, scope: string) => void;
};

/** warm 加载结果状态 */
export type SymbolIndexWarmStatus =
  | 'loaded'
  | 'already-warm'
  | 'missing'
  | 'expired'
  | 'discarded'
  | 'error';

/** warm 加载结果 */
export type SymbolIndexWarmResult = {
  /** 加载状态 */
  status: SymbolIndexWarmStatus;
  /** 哈希后的根键（不含原始路径） */
  rootKey: string;
  /** 载入内存的条目数 */
  entries: number;
  /** 丢弃/错误原因 */
  reason?: string;
};

/** 持久化清理结果 */
export type SymbolIndexPruneResult = {
  /** 超龄删除数 */
  removedExpired: number;
  /** 超字节上限删除数 */
  removedOversized: number;
  /** 超根数量上限删除数 */
  removedOverflow: number;
};

/** 持久化符号索引存储（在内存存储基础上增加 warm/落盘/清理能力） */
export type PersistentSymbolIndexStore = SymbolIndexStore & {
  /** warm 加载某根索引（已在内存则直接返回，不重复读盘） */
  warm(root: string): Promise<SymbolIndexWarmResult>;
  /** 批量 warm 多个根（启动期预热） */
  warmRoots(roots: readonly string[]): Promise<SymbolIndexWarmResult[]>;
  /** 标记某根待落盘（多次调用合并为一次写入） */
  scheduleSave(root: string): void;
  /** 等待所有待落盘写入完成 */
  flush(): Promise<void>;
  /** 清理超龄/超大/超数量的持久化文件 */
  prunePersisted(): Promise<SymbolIndexPruneResult>;
  /** 某根是否已完成 warm（含首次无文件） */
  isWarm(root: string): boolean;
};

/** 持久化文件内单条记录 */
type PersistedEntryRecord = {
  /** 工作区相对路径 */
  path: string;
  /** 单文件索引条目 */
  entry: SymbolFileEntry;
};

/** 持久化文件结构 */
type PersistedSymbolIndexFile = {
  /** 格式版本 */
  version: number;
  /** 哈希根键（不落原始路径） */
  rootKey: string;
  /** 落盘时间（毫秒） */
  savedAt: number;
  /** 条目列表（Map 迭代顺序，尾部最新） */
  entries: PersistedEntryRecord[];
};

/** 待写入槽位（按根合并） */
type PendingWrite = {
  /** 是否有新的变更待写入 */
  dirty: boolean;
  /** 当前写入任务 */
  running: Promise<void> | null;
};

/** 解析结果 */
type ParsedPersistedFile =
  | { status: 'loaded'; records: PersistedEntryRecord[]; reason?: string }
  | { status: 'discarded' | 'expired'; reason: string };

/** UTF-8 字节数（用 TextEncoder 估算，避免依赖全局 Buffer 类型） */
function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** 判断错误是否为文件不存在 */
function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT';
}

/** 解析正整数配置，非法回退 */
function resolvePositive(value: number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  return fallback;
}

/** 根路径规范化（统一分隔符、去尾分隔符；Windows 盘符路径与 win32 平台转小写） */
export function normalizeSymbolRoot(root: string): string {
  const unified = root
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/\/$/, '');
  const isWindowsPath = /^[a-zA-Z]:\//.test(unified);
  return isWindowsPath || process.platform === 'win32' ? unified.toLowerCase() : unified;
}

/** FNV-1a 32 位哈希（seed 可区分多路，拼接为 16 位十六进制根键） */
function fnv1a(text: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** 计算根哈希键（不暴露原始路径，持久化文件名与文件内根键均使用该值） */
export function computeSymbolRootKey(root: string): string {
  const normalized = normalizeSymbolRoot(root);
  const head = fnv1a(normalized, 0x811c9dc5).toString(16).padStart(8, '0');
  const tail = fnv1a(normalized, 0x9e3779b1).toString(16).padStart(8, '0');
  return `${head}${tail}`;
}

/** 校验持久化的单条符号形状 */
function isValidStoredSymbol(value: unknown): boolean {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const symbol = value as Record<string, unknown>;
  return (
    typeof symbol.name === 'string' &&
    typeof symbol.path === 'string' &&
    typeof symbol.line === 'number' &&
    typeof symbol.kind === 'string'
  );
}

/** 校验持久化条目可用（结构合法、带内容指纹、符号形状可信） */
function isUsablePersistedEntry(value: unknown): value is SymbolFileEntry {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const entry = value as SymbolFileEntry;
  return (
    isValidSymbolFileEntry(entry) &&
    typeof entry.fingerprint === 'string' &&
    entry.symbols.every((symbol) => isValidStoredSymbol(symbol))
  );
}

/** 解析持久化文本，按版本/根键/年龄/条目合法性筛选 */
function parsePersistedFile(input: {
  text: string;
  rootKey: string;
  now: number;
  maxAgeMs: number;
  maxFiles: number;
}): ParsedPersistedFile {
  let parsed: Partial<PersistedSymbolIndexFile>;
  try {
    parsed = JSON.parse(input.text) as Partial<PersistedSymbolIndexFile>;
  } catch {
    return { status: 'discarded', reason: 'corrupt' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { status: 'discarded', reason: 'corrupt' };
  }
  if (parsed.version !== SYMBOL_INDEX_PERSIST_VERSION) {
    return { status: 'discarded', reason: 'version' };
  }
  if (parsed.rootKey !== input.rootKey) {
    return { status: 'discarded', reason: 'root-key' };
  }
  if (!Array.isArray(parsed.entries) || typeof parsed.savedAt !== 'number') {
    return { status: 'discarded', reason: 'shape' };
  }
  // info 超龄文件直接丢弃，避免旧符号长期驻留
  if (input.now - parsed.savedAt > input.maxAgeMs) {
    return { status: 'expired', reason: 'age' };
  }
  const records: PersistedEntryRecord[] = [];
  for (const candidate of parsed.entries) {
    if (!candidate || typeof candidate !== 'object') {
      continue;
    }
    const record = candidate as PersistedEntryRecord;
    if (typeof record.path === 'string' && isUsablePersistedEntry(record.entry)) {
      records.push({ path: record.path, entry: record.entry });
    }
  }
  if (records.length === 0) {
    return { status: 'discarded', reason: parsed.entries.length > 0 ? 'entries' : 'empty' };
  }
  // info 条目超上限时保留最新部分（Map 顺序尾部为最新）
  const capped = records.length > input.maxFiles ? records.slice(-input.maxFiles) : records;
  return {
    status: 'loaded',
    records: capped,
    reason: capped.length < parsed.entries.length ? 'partial' : undefined,
  };
}

/** 创建符号索引磁盘持久化存储（内存存储 + 根键哈希文件 + 异步合并写入） */
export function createPersistentSymbolIndexStore(
  options: SymbolIndexPersistenceOptions,
): PersistentSymbolIndexStore {
  const io = options.io;
  const baseDir = options.baseDir;
  const maxFiles = resolveSymbolFileLimit(options.maxFiles ?? DEFAULT_MAX_SYMBOL_FILES);
  const maxPersistBytes = resolvePositive(
    options.maxPersistBytes,
    DEFAULT_SYMBOL_INDEX_MAX_PERSIST_BYTES,
  );
  const maxAgeMs = resolvePositive(options.maxAgeMs, DEFAULT_SYMBOL_INDEX_MAX_AGE_MS);
  const maxRoots = resolvePositive(options.maxRoots, DEFAULT_SYMBOL_INDEX_MAX_ROOTS);
  const now = options.now ?? Date.now;
  const reportError = (error: unknown, scope: string): void => {
    try {
      options.onError?.(error, scope);
    } catch {
      // info 错误回调自身异常不向外扩散
    }
  };

  // info 内存索引复用纯核心存储，容量与淘汰语义保持不变
  const store = createSymbolIndexStore({ maxFiles });
  const warmed = new Set<string>();
  const warming = new Map<string, Promise<SymbolIndexWarmResult>>();
  const pending = new Map<string, PendingWrite>();
  // info IO 失败后回退内存构建，本进程内不再尝试落盘
  let persistenceAvailable = true;

  /** 某根的持久化文件路径（文件名为根哈希） */
  const fileOf = (root: string): string =>
    path.join(baseDir, `${computeSymbolRootKey(root)}.json`);

  /** 安全删除（失败仅上报） */
  const safeRemove = async (target: string): Promise<void> => {
    try {
      await io.remove(target);
    } catch (error) {
      reportError(error, 'remove');
    }
  };

  /** 按当前内存快照生成持久化 JSON；空索引或始终超限返回 null（删除文件） */
  const buildPayload = (root: string): string | null => {
    const fileMap = store.get(root);
    if (!fileMap || fileMap.size === 0) {
      return null;
    }
    const records: PersistedEntryRecord[] = [...fileMap.entries()].map(([rel, entry]) => ({
      path: rel,
      entry,
    }));
    const capped = records.length > maxFiles ? records.slice(-maxFiles) : records;
    const header = {
      version: SYMBOL_INDEX_PERSIST_VERSION,
      rootKey: computeSymbolRootKey(root),
      savedAt: now(),
    };
    // info 超出字节上限时从最旧条目开始丢弃，直到可落盘或清空
    const working = [...capped];
    while (working.length > 0) {
      const payload: PersistedSymbolIndexFile = { ...header, entries: working };
      const json = JSON.stringify(payload);
      if (utf8ByteLength(json) <= maxPersistBytes) {
        return json;
      }
      working.shift();
    }
    return null;
  };

  /** 原子写入某根快照 */
  const writeSnapshot = async (root: string): Promise<void> => {
    const target = fileOf(root);
    const json = buildPayload(root);
    if (json === null) {
      await safeRemove(target);
      return;
    }
    await io.mkdirp(baseDir);
    const tempTarget = `${target}.${process.pid}.tmp`;
    await io.writeFile(tempTarget, json);
    await io.rename(tempTarget, target);
  };

  /** 单槽写入循环（合并写入期间累积的多次变更） */
  const drainSlot = async (root: string, slot: PendingWrite): Promise<void> => {
    while (slot.dirty) {
      slot.dirty = false;
      try {
        await writeSnapshot(root);
      } catch (error) {
        // info 写入失败即停止后续落盘，查询继续走内存索引
        persistenceAvailable = false;
        reportError(error, 'write');
        return;
      }
    }
  };

  /** 启动写入循环（循环结束后若又有变更则自动续跑） */
  const startWriteLoop = (root: string, slot: PendingWrite): Promise<void> => {
    slot.running = (async () => {
      try {
        await drainSlot(root, slot);
      } finally {
        slot.running = null;
        if (persistenceAvailable && slot.dirty) {
          slot.running = startWriteLoop(root, slot);
        } else {
          pending.delete(root);
        }
      }
    })();
    return slot.running;
  };

  /** 标记某根待落盘（未 warm 的根不写，避免覆盖既有磁盘索引） */
  const scheduleSave = (root: string): void => {
    if (!persistenceAvailable || !warmed.has(root)) {
      return;
    }
    let slot = pending.get(root);
    if (!slot) {
      slot = { dirty: false, running: null };
      pending.set(root, slot);
    }
    slot.dirty = true;
    if (!slot.running) {
      startWriteLoop(root, slot);
    }
  };

  /** warm 加载实现（缺失/损坏/超龄均回退为空索引，后续增量同步会重新建索引） */
  const loadRoot = async (root: string): Promise<SymbolIndexWarmResult> => {
    const rootKey = computeSymbolRootKey(root);
    if (store.size(root) > 0) {
      warmed.add(root);
      return { status: 'already-warm', rootKey, entries: store.size(root) };
    }
    warmed.add(root);
    const target = fileOf(root);
    let text: string;
    try {
      const info = await io.stat(target);
      if (info.size > maxPersistBytes) {
        await safeRemove(target);
        return { status: 'discarded', rootKey, entries: 0, reason: 'oversized' };
      }
      text = await io.readFile(target);
    } catch (error) {
      if (isNotFound(error)) {
        return { status: 'missing', rootKey, entries: 0 };
      }
      reportError(error, 'read');
      return { status: 'error', rootKey, entries: 0, reason: 'read' };
    }
    const parsed = parsePersistedFile({ text, rootKey, now: now(), maxAgeMs, maxFiles });
    if (parsed.status !== 'loaded') {
      await safeRemove(target);
      return { status: parsed.status, rootKey, entries: 0, reason: parsed.reason };
    }
    // info 直接写入内存存储，避免 warm 过程触发额外落盘
    for (const record of parsed.records) {
      store.set(root, record.path, record.entry);
    }
    return {
      status: 'loaded',
      rootKey,
      entries: parsed.records.length,
      reason: parsed.reason,
    };
  };

  /** warm 某根（并发调用复用同一加载任务） */
  const warm = async (root: string): Promise<SymbolIndexWarmResult> => {
    if (warmed.has(root)) {
      return {
        status: 'already-warm',
        rootKey: computeSymbolRootKey(root),
        entries: store.size(root),
      };
    }
    const inflight = warming.get(root);
    if (inflight) {
      return inflight;
    }
    const task = loadRoot(root);
    warming.set(root, task);
    try {
      return await task;
    } finally {
      warming.delete(root);
    }
  };

  return {
    maxFiles,
    get: (root) => store.get(root),
    set: (root, relPath, entry) => {
      store.set(root, relPath, entry);
      scheduleSave(root);
    },
    delete: (root, relPath) => {
      const deleted = store.delete(root, relPath);
      if (deleted) {
        scheduleSave(root);
      }
      return deleted;
    },
    prune: (root, validFiles) => {
      const removed = store.prune(root, validFiles);
      if (removed > 0) {
        scheduleSave(root);
      }
      return removed;
    },
    size: (root) => store.size(root),
    clear: (root) => {
      store.clear(root);
      scheduleSave(root);
    },
    clearAll: () => {
      store.clearAll();
      // info 已 warm 的根落盘空快照即删除对应文件；保留 warm 标记避免下次查询重复读盘
      for (const root of [...warmed]) {
        scheduleSave(root);
      }
    },
    warm,
    warmRoots: (roots) => Promise.all(roots.map((root) => warm(root))),
    scheduleSave,
    flush: async () => {
      for (;;) {
        const running = [...pending.values()]
          .map((slot) => slot.running)
          .filter((task): task is Promise<void> => task !== null);
        if (running.length === 0) {
          return;
        }
        await Promise.all(running);
      }
    },
    prunePersisted: async () => {
      const result: SymbolIndexPruneResult = {
        removedExpired: 0,
        removedOversized: 0,
        removedOverflow: 0,
      };
      let names: string[];
      try {
        names = await io.listDir(baseDir);
      } catch (error) {
        if (!isNotFound(error)) {
          reportError(error, 'list');
        }
        return result;
      }
      const remaining: Array<{ target: string; mtimeMs: number }> = [];
      for (const name of names) {
        if (!name.endsWith('.json')) {
          continue;
        }
        const target = path.join(baseDir, name);
        let info: { mtimeMs: number; size: number };
        try {
          info = await io.stat(target);
        } catch (error) {
          if (!isNotFound(error)) {
            reportError(error, 'stat');
          }
          continue;
        }
        if (now() - info.mtimeMs > maxAgeMs) {
          await safeRemove(target);
          result.removedExpired += 1;
          continue;
        }
        if (info.size > maxPersistBytes) {
          await safeRemove(target);
          result.removedOversized += 1;
          continue;
        }
        remaining.push({ target, mtimeMs: info.mtimeMs });
      }
      if (remaining.length > maxRoots) {
        remaining.sort((a, b) => b.mtimeMs - a.mtimeMs);
        for (const stale of remaining.slice(maxRoots)) {
          await safeRemove(stale.target);
          result.removedOverflow += 1;
        }
      }
      return result;
    },
    isWarm: (root) => warmed.has(root),
  };
}

/** 创建基于 node:fs 的默认持久化 IO */
export function createNodeSymbolIndexPersistenceIo(): SymbolIndexPersistenceIo {
  return {
    readFile: (target) => fs.readFile(target, 'utf8'),
    writeFile: (target, data) => fs.writeFile(target, data, 'utf8'),
    rename: (from, to) => fs.rename(from, to),
    remove: async (target) => {
      await fs.rm(target, { force: true });
    },
    listDir: async (dir) => {
      try {
        return await fs.readdir(dir);
      } catch (error) {
        if (isNotFound(error)) {
          return [];
        }
        throw error;
      }
    },
    stat: async (target) => {
      const info = await fs.stat(target);
      return { mtimeMs: info.mtimeMs, size: info.size };
    },
    mkdirp: async (dir) => {
      await fs.mkdir(dir, { recursive: true });
    },
  };
}
