/**
 * 压缩写入路径（追加式）
 *
 * 口径：压缩只**追加**一条压缩记录，原消息条目在存储层原样保留；
 * 发送视图由「摘要 + 保留尾部」投影得到，历史不被物理删除。
 * 因此压缩调用永不丢弃摘要为空等调用（是否发起压缩由调用方决策）。
 */
import {
  CONTEXT_ENTRY_VERSION,
  isMessageEntry,
  type CompactionContextEntry,
  type ContextEntry,
} from './types';

/** 压缩写入入参 */
export interface ApplyCompactionInput {
  /** 现有条目序列（不被修改） */
  entries: readonly ContextEntry[];
  /** 摘要正文（允许为空串） */
  summary: string;
  /** 首个保留条目 id */
  firstKeptEntryId: string;
  /** 压缩前 token 数 */
  tokensBefore: number;
  /** 压缩后 token 估算 */
  tokensAfter?: number;
  /** 压缩来源 */
  method?: 'summary' | 'fallback';
  /** 压缩线路 */
  line?: 'native' | 'local-summary';
  /** 原生压缩签名块（原样回放） */
  signature?: string;
  /** 死路告警 */
  warning?: string;
  /** 新条目 id 生成器（可注入，便于测试确定性） */
  createId?: () => string;
  /** 新条目时间戳（可注入） */
  now?: number;
  /** 父条目 id（缺省取末条） */
  parentId?: string | null;
}

/** 压缩写入结果 */
export interface ApplyCompactionResult {
  /** 追加压缩记录后的条目序列（新数组） */
  entries: ContextEntry[];
  /** 本次追加的压缩条目 */
  compactionEntry: CompactionContextEntry;
  /** 原消息是否全部保留（应恒为 true） */
  preservedAll: boolean;
  /** 遮蔽的条目 id（firstKeptEntryId 之前） */
  shadowedEntryIds: string[];
}

/** 本模块内条目 id 序号（同一毫秒内多次生成不重复） */
let entryIdSequence = 0;

/**
 * 生成压缩条目 id（时间戳 + 递增序号）
 *
 * @param timestamp 条目时间戳
 * @returns 形如 `cmp_<timestamp>_<seq>` 的条目 id
 */
function createLocalEntryId(timestamp: number): string {
  entryIdSequence += 1;
  return `cmp_${timestamp}_${entryIdSequence}`;
}

/**
 * 定位首个保留条目下标
 *
 * @param entries 条目序列
 * @param firstKeptEntryId 首个保留条目 id
 * @returns 命中下标；未命中返回 -1
 */
function findKeptBoundaryIndex(entries: readonly ContextEntry[], firstKeptEntryId: string): number {
  for (let index = 0; index < entries.length; index += 1) {
    if (entries[index].id === firstKeptEntryId) {
      return index;
    }
  }
  return -1;
}

/**
 * 采集被摘要遮蔽的消息条目 id
 *
 * @param entries 条目序列
 * @param boundaryIndex 首个保留条目下标（未命中为 -1）
 * @returns 边界之前的消息条目 id（按数组顺序）
 */
function collectShadowedEntryIds(entries: readonly ContextEntry[], boundaryIndex: number): string[] {
  if (boundaryIndex <= 0) {
    return [];
  }
  const shadowed: string[] = [];
  for (let index = 0; index < boundaryIndex; index += 1) {
    const entry = entries[index];
    if (isMessageEntry(entry)) {
      shadowed.push(entry.id);
    }
  }
  return shadowed;
}

/**
 * 解析父条目 id
 *
 * @param entries 条目序列
 * @param parentId 显式父条目 id（未传为 undefined）
 * @returns 父条目 id；缺省取末条条目 id，空序列为 null
 */
function resolveParentId(entries: readonly ContextEntry[], parentId?: string | null): string | null {
  if (parentId !== undefined) {
    return parentId;
  }
  if (entries.length === 0) {
    return null;
  }
  return entries[entries.length - 1].id;
}

/**
 * 追加压缩记录（不删除任何原条目）
 *
 * @param input 压缩写入入参
 * @returns 追加后的条目序列与压缩条目
 */
export function applyCompaction(input: ApplyCompactionInput): ApplyCompactionResult {
  const entries = input.entries;
  const timestamp = input.now ?? Date.now();
  const createId = input.createId ?? (() => createLocalEntryId(timestamp));
  const boundaryIndex = findKeptBoundaryIndex(entries, input.firstKeptEntryId);
  const shadowedEntryIds = collectShadowedEntryIds(entries, boundaryIndex);
  const compactionEntry: CompactionContextEntry = {
    id: createId(),
    parentId: resolveParentId(entries, input.parentId),
    timestamp,
    version: CONTEXT_ENTRY_VERSION,
    kind: 'compaction',
    summary: input.summary,
    firstKeptEntryId: input.firstKeptEntryId,
    tokensBefore: input.tokensBefore,
    ...(input.tokensAfter === undefined ? {} : { tokensAfter: input.tokensAfter }),
    ...(input.method === undefined ? {} : { method: input.method }),
    ...(input.line === undefined ? {} : { line: input.line }),
    ...(input.signature === undefined ? {} : { signature: input.signature }),
    ...(input.warning === undefined ? {} : { warning: input.warning }),
  };
  return {
    entries: [...entries, compactionEntry],
    compactionEntry,
    preservedAll: true,
    shadowedEntryIds,
  };
}
