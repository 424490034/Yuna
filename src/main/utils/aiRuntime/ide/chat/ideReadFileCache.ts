// info ideReadFileCache — 已读文件版本登记 + 正文读取缓存 + 原生 read 结果缓存
// info 指纹为 mtime+size，读写工具成功后统一登记，猜测执行提交时补登记
// info 正文缓存按字节预算 LRU 淘汰，同一指纹并发读取共享同一底层读（在途去重）
// info 已读登记与原生读结果按工具会话作用域隔离：主轮/子代理/advisor 互不影响

import { readTextFileWithMetadata } from '../../core/textEncoding';
import {
  currentToolStateScopeKey,
  isToolConversationScopeUnderThread,
} from './toolConversationScopeCore';

/** 已读文件指纹上限（小条目指纹，远小于正文缓存，可覆盖长会话） */
const SEEN_MAX_ENTRIES = 512;

/** 正文缓存字节预算（16MiB：单文件硬上限 2MB 的 8 倍余量） */
export const CACHE_MAX_BYTES = 16 * 1024 * 1024;

/** 原生 read 结果缓存字节预算（8MiB：只保存最近实际返回给模型的文本） */
const NATIVE_RESULT_MAX_BYTES = 8 * 1024 * 1024;

/** 读取缓存统计 */
export interface ReadFileCacheStats {
  /** 命中数 */
  hit: number;
  /** 未命中/指纹变化回源次数 */
  miss: number;
  /** 字节预算淘汰次数 */
  evict: number;
  /** 写后主动失效次数 */
  invalidate: number;
  /** 跳过次数（推测读作用域跳过 seen 登记等） */
  skip: number;
}

/** 模块级计数 */
let readFileCacheStats: ReadFileCacheStats = {
  hit: 0,
  miss: 0,
  evict: 0,
  invalidate: 0,
  skip: 0,
};

/** 缓存统计快照（含当前条目数与字节数） */
export function readIdeReadFileCacheStats(): ReadFileCacheStats & {
  entries: number;
  bytes: number;
} {
  let bytes = 0;
  for (const entry of cacheByAbsPath.values()) {
    bytes += entry.bytes;
  }
  for (const entry of nativeReadCache.values()) {
    bytes += entry.bytes;
  }
  return {
    ...readFileCacheStats,
    entries: cacheByAbsPath.size + nativeReadCache.size,
    bytes,
  };
}

/** 重置统计（仅测试/诊断使用） */
export function resetIdeReadFileCacheStats(): void {
  readFileCacheStats = { hit: 0, miss: 0, evict: 0, invalidate: 0, skip: 0 };
}

/** 已读文件指纹 */
interface SeenFingerprint {
  /** 修改时间毫秒 */
  mtimeMs: number;
  /** 文件字节数 */
  size: number;
}

/** 正文缓存条目 */
interface CachedFileText extends SeenFingerprint {
  /** 计入预算的字节数 */
  bytes: number;
  /** 全文读取 Promise（在途命中直接共享） */
  promise: Promise<{ text: string }>;
  /** 是否已成功结算 */
  settled: boolean;
}

/** 原生 read 结果缓存条目 */
interface CachedNativeRead extends SeenFingerprint {
  /** 线程 id（线程整体回收用） */
  threadId: string;
  /** 工具会话作用域键（主轮/子代理/advisor 读结果互不共享） */
  scopeKey: string;
  /** 绝对路径 */
  abs: string;
  /** 原始 path 选择器（含 :N-M / raw 等） */
  selector: string;
  /** 模型可见文本 */
  text: string;
  /** 计入预算的字节数 */
  bytes: number;
}

/** seen 登记项：版本指纹 + 该版本是否被完整展示 */
interface SeenRecord extends SeenFingerprint {
  /** 是否完整可见（截断/分页读只登记为已读，不满足写回所需的完整可见） */
  complete: boolean;
}

/** seen 登记表：作用域 + 路径 → 模型经 read 读过、或写工具写成功的文件版本指纹 */
const seenFingerprintByAbs = new Map<string, SeenRecord>();

/** seen 登记键（作用域 + 绝对路径） */
function seenKey(abs: string): string {
  return `${currentToolStateScopeKey()}\u0000${abs}`;
}

/** 正文缓存表（Map 插入序即 LRU 序，命中即重插尾部） */
const cacheByAbsPath = new Map<string, CachedFileText>();

/** 原生 read 结果缓存表（按线程+路径+选择器+版本隔离） */
const nativeReadCache = new Map<string, CachedNativeRead>();

/** 原生 read 结果缓存当前字节数 */
let nativeReadBytes = 0;

/** 按字节预算淘汰正文缓存（从最旧开始） */
function evictTextCacheToBudget(): void {
  let total = 0;
  for (const entry of cacheByAbsPath.values()) {
    total += entry.bytes;
  }
  for (const [key, entry] of cacheByAbsPath) {
    if (total <= CACHE_MAX_BYTES) {
      break;
    }
    cacheByAbsPath.delete(key);
    total -= entry.bytes;
    readFileCacheStats.evict += 1;
  }
}

/** 按字节预算淘汰原生 read 结果缓存（从最旧开始） */
function evictNativeCacheToBudget(): void {
  for (const [key, entry] of nativeReadCache) {
    if (nativeReadBytes <= NATIVE_RESULT_MAX_BYTES) {
      break;
    }
    nativeReadCache.delete(key);
    nativeReadBytes -= entry.bytes;
    readFileCacheStats.evict += 1;
  }
}

/**
 * 登记“模型已见过该文件的该版本”（read 成功 / write、edit 写成功后调用）
 * @param abs 文件绝对路径
 * @param stat 该版本的 stat 指纹
 * @param options complete=false 表示该版本只被截断/分页展示（默认完整可见）
 */
export function markFileSeen(
  abs: string,
  stat: SeenFingerprint,
  options?: { complete?: boolean },
): void {
  const key = seenKey(abs);
  const existing = seenFingerprintByAbs.get(key);
  const sameVersion =
    existing !== undefined && existing.mtimeMs === stat.mtimeMs && existing.size === stat.size;
  // info 同版本只允许从已读升级为完整可见，不因后一次分页读降级
  const requestedComplete = options?.complete !== false;
  const complete = requestedComplete || (sameVersion && existing !== undefined && existing.complete);
  seenFingerprintByAbs.delete(key);
  seenFingerprintByAbs.set(key, { mtimeMs: stat.mtimeMs, size: stat.size, complete });
  while (seenFingerprintByAbs.size > SEEN_MAX_ENTRIES) {
    const oldest = seenFingerprintByAbs.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    seenFingerprintByAbs.delete(oldest);
  }
}

/** 校验模型是否读过该文件（只比较版本指纹） */
export function hasSeenFile(abs: string): boolean {
  return seenFingerprintByAbs.has(seenKey(abs));
}

/** 校验模型是否读过该文件的当前版本（分页读也算已读，用于 edit 等局部操作） */
export function hasSeenCurrentVersion(abs: string, stat: SeenFingerprint): boolean {
  const seen = seenFingerprintByAbs.get(seenKey(abs));
  return seen !== undefined && seen.mtimeMs === stat.mtimeMs && seen.size === stat.size;
}

/** 校验模型是否完整看过该文件的当前版本（write 回写新旧版本判定用） */
export function hasSeenCompleteVersion(abs: string, stat: SeenFingerprint): boolean {
  const seen = seenFingerprintByAbs.get(seenKey(abs));
  return (
    seen !== undefined &&
    seen.complete &&
    seen.mtimeMs === stat.mtimeMs &&
    seen.size === stat.size
  );
}

/**
 * 读取文件全文（带指纹缓存）：stat 指纹命中复用缓存（含在途读取），未命中/变更回源并写缓存
 * @param abs 文件绝对路径
 * @param stat 调用方已获取的 stat 指纹
 * @returns 全文文本
 */
export function readFileTextWithFingerprintCache(
  abs: string,
  stat: SeenFingerprint,
): Promise<{ text: string }> {
  const cached = cacheByAbsPath.get(abs);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    readFileCacheStats.hit += 1;
    cacheByAbsPath.delete(abs);
    cacheByAbsPath.set(abs, cached);
    if (cached.settled) {
      markFileSeen(abs, stat);
    }
    return cached.promise;
  }
  readFileCacheStats.miss += 1;
  const promise = readTextFileWithMetadata(abs).then((meta) => ({ text: meta.text }));
  const entry: CachedFileText = {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    bytes: stat.size,
    promise,
    settled: false,
  };
  cacheByAbsPath.set(abs, entry);
  promise.then(
    () => {
      entry.settled = true;
      markFileSeen(abs, stat);
    },
    () => {
      if (cacheByAbsPath.get(abs) === entry) {
        cacheByAbsPath.delete(abs);
      }
    },
  );
  evictTextCacheToBudget();
  return promise;
}

/** 原生 read 结果缓存键（工具会话作用域 + 线程 + 绝对路径 + 选择器 + 版本） */
export function nativeReadResultKey(
  threadId: string,
  abs: string,
  selector: string,
  stat: SeenFingerprint,
): string {
  return `${currentToolStateScopeKey(threadId)}\u0000${threadId}\u0000${abs}\u0000${selector}\u0000${stat.mtimeMs}\u0000${stat.size}`;
}

/** 记录一次在途去重命中（并发重复读共享同一执行，统计口径与缓存命中同列） */
export function recordNativeReadInFlightHit(): void {
  readFileCacheStats.hit += 1;
}

/** 读取原生 read 结果缓存（命中即刷新 LRU） */
export function getCachedNativeReadResult(key: string): string | undefined {
  const entry = nativeReadCache.get(key);
  if (!entry) {
    readFileCacheStats.miss += 1;
    return undefined;
  }
  readFileCacheStats.hit += 1;
  nativeReadCache.delete(key);
  nativeReadCache.set(key, entry);
  return entry.text;
}

/** 写入原生 read 结果缓存（超预算按 LRU 淘汰） */
export function setCachedNativeReadResult(
  key: string,
  threadId: string,
  abs: string,
  selector: string,
  stat: SeenFingerprint,
  text: string,
): void {
  nativeReadCache.delete(key);
  // info 作用域取写入时刻环境作用域：与调用方缓存键同口径，切分回读一致
  const bytes = Math.max(1, Buffer.byteLength(text, 'utf8'));
  nativeReadCache.set(key, {
    threadId,
    scopeKey: currentToolStateScopeKey(threadId),
    abs,
    selector,
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    text,
    bytes,
  });
  nativeReadBytes += bytes;
  evictNativeCacheToBudget();
}

/** 清空指定线程下全部作用域的原生 read 结果缓存（线程删除联动） */
export function clearThreadNativeReadResults(threadId: string): void {
  for (const [key, entry] of nativeReadCache) {
    if (entry.threadId !== threadId) {
      continue;
    }
    nativeReadCache.delete(key);
    nativeReadBytes -= entry.bytes;
  }
}

/** 清空单个工具会话作用域的原生 read 结果缓存（每轮开始/advisor 结束调用） */
export function clearToolConversationScopeReadResults(scopeKey: string): void {
  for (const [key, entry] of nativeReadCache) {
    if (entry.scopeKey !== scopeKey) {
      continue;
    }
    nativeReadCache.delete(key);
    nativeReadBytes -= entry.bytes;
  }
}

/** 回收单个工具会话作用域的已读版本登记与原生读结果（作用域销毁联动） */
export function clearToolConversationScopeState(scopeKey: string): void {
  const prefix = `${scopeKey}\u0000`;
  for (const key of [...seenFingerprintByAbs.keys()]) {
    if (key.startsWith(prefix)) {
      seenFingerprintByAbs.delete(key);
    }
  }
  clearToolConversationScopeReadResults(scopeKey);
}

/** 回收线程下全部作用域的已读登记与原生读结果（线程删除联动） */
export function clearThreadToolConversationState(threadId: string): void {
  for (const key of [...seenFingerprintByAbs.keys()]) {
    const scopeKey = key.slice(0, key.indexOf('\u0000'));
    if (isToolConversationScopeUnderThread(scopeKey, threadId)) {
      seenFingerprintByAbs.delete(key);
    }
  }
  clearThreadNativeReadResults(threadId);
}

/** 失效指定路径的原生 read 结果缓存（写/编辑成功后调用） */
export function invalidateNativeReadResultsForPath(abs: string): void {
  for (const [key, entry] of nativeReadCache) {
    if (entry.abs !== abs) {
      continue;
    }
    nativeReadCache.delete(key);
    nativeReadBytes -= entry.bytes;
    readFileCacheStats.invalidate += 1;
  }
}

/** 文本缓存失效（正文缓存 + 原生 read 结果缓存同步失效） */
export function invalidateCachedFileText(abs: string): void {
  if (cacheByAbsPath.delete(abs)) {
    readFileCacheStats.invalidate += 1;
  }
  invalidateNativeReadResultsForPath(abs);
}
