// info ideReadFileCache — read_file 结果指纹缓存（LRU + mtime/size 双校验）
// info 推测执行思想落地（基于 effect 指纹 + 结果复用的形态）：
// info - 系统提示强制 edit_file 前重读目标文件，同一文件在相邻 step 被反复全文读取；
// info - 指纹（mtime+size）未变时复用缓存文本，省去重复 IO 与编码嗅探；文件变更自动回源；
// info - 缓存值为在途/已决 Promise：同指纹并发读取共享同一底层读（在途去重），失败即删条目待重试；
// info - 读取全异步（不阻塞事件循环）；缓存为纯读加速，未命中/校验失败一律回退原始读取路径；
// info - write_file/edit_file 写成功后主动失效对应条目（双保险），外部进程修改由指纹校验兜底。

import { readTextFileWithMetadata } from '../../core/textEncoding';
import { isSpeculativeReadScopeActive } from './speculativeReadScope';

/** 缓存字节预算（16MiB：单文件硬上限 2MB 的 8 倍余量，典型源文件可容纳数百个） */
export const CACHE_MAX_BYTES = 16 * 1024 * 1024;

/** 缓存条目：指纹 + 计入预算的字节数 + 在途/已决读取 Promise + 是否已成功结算 */
interface CachedFileText {
  // info 指纹：stat.mtimeMs
  mtimeMs: number;
  // info 指纹：stat.size
  size: number;
  // info 计入字节预算的规模（文件字节数）
  bytes: number;
  // info 全文读取 Promise（在途命中直接共享；resolve 值仅含 text）
  promise: Promise<{ text: string }>;
  // info 是否已成功结算（命中路径据此决定是否即时重登记 seen）
  settled: boolean;
}

/** 模块级缓存（跨对话轮共享；Map 插入序 = LRU，命中即重插尾部） */
const cacheByAbsPath = new Map<string, CachedFileText>();

/** read_file 缓存计数快照 */
export interface ReadFileCacheStats {
  /** 指纹命中次数 */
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

/** 模块级计数（零额外 IO） */
let readFileCacheStats: ReadFileCacheStats = {
  hit: 0,
  miss: 0,
  evict: 0,
  invalidate: 0,
  skip: 0,
};

/** 读取计数快照（含当前条目数与字节数） */
export function readIdeReadFileCacheStats(): ReadFileCacheStats & {
  entries: number;
  bytes: number;
} {
  let bytes = 0;
  for (const entry of cacheByAbsPath.values()) {
    bytes += entry.bytes;
  }
  return { ...readFileCacheStats, entries: cacheByAbsPath.size, bytes };
}

/** 重置计数（仅测试使用） */
export function resetIdeReadFileCacheStats(): void {
  readFileCacheStats = { hit: 0, miss: 0, evict: 0, invalidate: 0, skip: 0 };
}

/**
 * 按字节预算选出需淘汰的键（LRU 序输入：旧 → 新）：
 * 累计字节超出预算即从头（最旧）淘汰，直到预算内
 * @param lruEntries 缓存条目（按 LRU 旧→新）
 * @param budgetBytes 字节预算
 * @returns 需淘汰的键列表（按淘汰先后）
 */
export function selectByteBudgetEvictions(
  lruEntries: Array<{ key: string; bytes: number }>,
  budgetBytes: number,
): string[] {
  let total = 0;
  for (const entry of lruEntries) {
    total += entry.bytes;
  }
  const evictions: string[] = [];
  for (const entry of lruEntries) {
    if (total <= budgetBytes) {
      break;
    }
    evictions.push(entry.key);
    total -= entry.bytes;
  }
  return evictions;
}

/** 超预算时按 LRU 淘汰（新条目插入后调用；命中触碰不改变总量，无需重跑） */
function evictToBudget(): void {
  const evictions = selectByteBudgetEvictions(
    [...cacheByAbsPath.entries()].map(([key, entry]) => ({ key, bytes: entry.bytes })),
    CACHE_MAX_BYTES,
  );
  for (const key of evictions) {
    if (cacheByAbsPath.delete(key)) {
      readFileCacheStats.evict += 1;
    }
  }
}

/**
 * 读取文件全文（异步 + 指纹缓存）：stat 指纹命中复用缓存（含在途读取），未命中/变更回源并写缓存
 * @param abs 文件绝对路径（调用方已完成白名单/大小上限校验）
 * @param stat 调用方已获取的 stat 指纹（mtimeMs/size）
 * @returns 全文文本（仅含 text 字段；调用方只消费 text）
 */
export function readFileTextWithFingerprintCache(
  abs: string,
  stat: { mtimeMs: number; size: number },
): Promise<{ text: string }> {
  const cached = cacheByAbsPath.get(abs);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    readFileCacheStats.hit += 1;
    // info LRU 触碰：重插到 Map 尾部保持近期活跃
    cacheByAbsPath.delete(abs);
    cacheByAbsPath.set(abs, cached);
    // info 已决命中即时重登记"已读当前版本"（在途命中由结算回调统一登记）；
    // info 推测读作用域内跳过登记（认领提交时才补登，丢弃保持未读）
    if (cached.settled && !isSpeculativeReadScopeActive()) {
      markFileSeen(abs, stat);
    }
    return cached.promise;
  }
  readFileCacheStats.miss += 1;
  // info 回源读取（含编码嗅探）：Promise 先行入表——同指纹并发读取共享同一底层读（在途去重）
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
      // info 成功结算：标记条目状态并登记"本版本已读"（seen 表独立于文本缓存，防 LRU 淘汰误伤编辑校验）
      // info 迟到成功（条目不匹配/写后失效竞态）会把 seen 回退为旧版本：编辑门随后保守要求重读，无错误放行
      // info 推测读作用域内跳过登记（提交时刻由认领链路补登，丢弃保持未读）
      entry.settled = true;
      if (!isSpeculativeReadScopeActive()) {
        markFileSeen(abs, stat);
      }
    },
    () => {
      // info 失败删条目（自校验：迟到失败不误删同路径新条目），下次读取自然重试
      if (cacheByAbsPath.get(abs) === entry) {
        cacheByAbsPath.delete(abs);
      }
    },
  );
  evictToBudget();
  return promise;
}

/** seen 登记条目上限（小条目仅指纹，远大于文本缓存条目数即可覆盖长会话） */
const SEEN_MAX_ENTRIES = 512;

/** seen 登记表：模型经 read_file 读过（或写工具写成功）的文件版本指纹 */
const seenFingerprintByAbs = new Map<string, { mtimeMs: number; size: number }>();

/**
 * 登记"模型已见过文件的该版本"（read_file 读取后 / write_file、edit_file 写成功后调用）
 * @param abs 文件绝对路径
 * @param stat 该版本的 stat 指纹
 */
export function markFileSeen(
  abs: string,
  stat: { mtimeMs: number; size: number },
): void {
  seenFingerprintByAbs.delete(abs);
  seenFingerprintByAbs.set(abs, { mtimeMs: stat.mtimeMs, size: stat.size });
  while (seenFingerprintByAbs.size > SEEN_MAX_ENTRIES) {
    const oldest = seenFingerprintByAbs.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    seenFingerprintByAbs.delete(oldest);
  }
}

/**
 * 校验模型是否读过该文件（不比较版本指纹）
 *
 * 用于 edit：hashline 快照头由 IDE 侧校验内容新鲜度，外层只需要求「读过」，
 * 避免 IDE 打开/格式化只改 mtime 但内容未变时被误判为过期。
 * @param abs 文件绝对路径
 * @returns true 已读过该文件
 */
export function hasSeenFile(abs: string): boolean {
  return seenFingerprintByAbs.has(abs);
}

/**
 * 校验模型是否读过文件的当前版本（edit_file 防过期编辑门，与 IDE enforceSeenLines 一致）
 * @param abs 文件绝对路径
 * @param stat 当前 stat 指纹
 * @returns true 已读过当前版本（或写工具刚写过）；false 未读过/已过期/从未读取
 */
export function hasSeenCurrentVersion(
  abs: string,
  stat: { mtimeMs: number; size: number },
): boolean {
  const seen = seenFingerprintByAbs.get(abs);
  return (
    seen !== undefined &&
    seen.mtimeMs === stat.mtimeMs &&
    seen.size === stat.size
  );
}

/**
 * 主动失效缓存条目（write_file/edit_file 写成功后调用）
 * @param abs 文件绝对路径
 */
export function invalidateCachedFileText(abs: string): void {
  if (cacheByAbsPath.delete(abs)) {
    readFileCacheStats.invalidate += 1;
  }
}
