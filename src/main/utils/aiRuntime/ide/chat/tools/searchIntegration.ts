/**
 * searchIntegration — grep / glob 工具的检索机制接线
 * grep 命中经有界批式流回传（批 1024 / 在途队列 8：慢消费者暂停生产者而非无界堆积）；
 * glob 无命中且模式为字面量路径时，用模糊路径打分给出最接近的候选。
 */

import { aiLogger } from '../../../../logger';
import { formatGrepHits, type GrepHit } from '../workspaceToolsCore';
import {
  BoundedMatchStream,
  STREAM_BATCH,
  STREAM_QUEUE,
  type BoundedStreamStats,
} from './boundedStream';
import { fuzzyFindPaths, type FuzzyPathMatch } from './fuzzyPath';

/** 模糊建议的超时预算（毫秒；超时即放弃建议，不影响主结果） */
const FUZZY_SUGGEST_TIMEOUT_MS = 250;

/** 模糊建议条数上限 */
const FUZZY_SUGGEST_MAX = 5;

/** glob 通配符判定：含通配符的模式不产建议（通配模式无「拼写错误」语义） */
const GLOB_META_RE = /[*?[\]{}()!+@]/;

/** 有界收集流（批量投递 + 背压；供 grep 命中/输出行等通用条目使用） */
export interface BoundedCollector<T> {
  /** 投递单条 */
  push(item: T): Promise<void>;
  /** 投递多条（保持顺序） */
  pushMany(items: readonly T[]): Promise<void>;
  /** 等待全部在途批次完成 */
  finish(): Promise<BoundedStreamStats>;
}

/** 创建有界收集流：emit 同步写入 sink，按投递顺序追加 */
export function createBoundedCollector<T>(sink: T[]): BoundedCollector<T> {
  const stream = new BoundedMatchStream<T>({
    batchSize: STREAM_BATCH,
    queueLimit: STREAM_QUEUE,
    emit: (batch) => {
      for (const item of batch) {
        sink.push(item);
      }
    },
  });
  return {
    async push(item: T): Promise<void> {
      await stream.push(item);
    },
    async pushMany(items: readonly T[]): Promise<void> {
      for (const item of items) {
        await stream.push(item);
      }
    },
    async finish(): Promise<BoundedStreamStats> {
      return stream.finish();
    },
  };
}

/** 命中收集流（push 逐文件投递命中，finish 等待全部在途批完成） */
export interface GrepHitStream {
  push(hits: readonly GrepHit[]): Promise<void>;
  finish(): Promise<BoundedStreamStats>;
}

/**
 * 创建命中收集流：emit 同步写入 sink，
 * 多批并发时仍按投递顺序追加（微任务按创建顺序执行），因此输出顺序与直接收集一致。
 */
export function createGrepHitStream(sink: GrepHit[]): GrepHitStream {
  const collector = createBoundedCollector<GrepHit>(sink);
  return {
    async push(hits: readonly GrepHit[]): Promise<void> {
      await collector.pushMany(hits);
    },
    async finish(): Promise<BoundedStreamStats> {
      const stats = await collector.finish();
      if (stats.batches > 1) {
        aiLogger.info(
          `[ide-agent] grep 命中经有界流分 ${stats.batches} 批回传（共 ${stats.delivered} 条）`,
        );
      }
      return stats;
    },
  };
}

/** 命中格式化（经有界流分批拼接；空命中沿用既有占位文案） */
export async function formatGrepHitsBounded(hits: readonly GrepHit[]): Promise<string> {
  if (hits.length === 0) {
    return formatGrepHits([]);
  }
  const lines = formatGrepHits([...hits]).split('\n');
  const collected: string[] = [];
  const stream = new BoundedMatchStream<string>({
    batchSize: STREAM_BATCH,
    queueLimit: STREAM_QUEUE,
    emit: (batch) => {
      for (const line of batch) {
        collected.push(line);
      }
    },
  });
  for (const line of lines) {
    await stream.push(line);
  }
  const stats = await stream.finish();
  if (stats.batches > 1) {
    aiLogger.info(
      `[ide-agent] grep 输出分 ${stats.batches} 批回传（共 ${stats.delivered} 行）`,
    );
  }
  return collected.join('\n');
}

/**
 * 模糊建议：仅字面量模式（无通配符）且无命中时给出，
 * 按子序列打分降序、路径深度升序取前 K 条；超时/取消时放弃建议。
 */
export function suggestPathsForLiteralPattern(
  candidates: readonly string[],
  pattern: string,
  maxResults = FUZZY_SUGGEST_MAX,
): FuzzyPathMatch[] {
  const trimmed = pattern.trim();
  if (trimmed === '' || GLOB_META_RE.test(trimmed)) {
    return [];
  }
  try {
    return fuzzyFindPaths(
      candidates.map((entry) => ({ path: entry, isDirectory: false })),
      { query: trimmed, maxResults, timeoutMs: FUZZY_SUGGEST_TIMEOUT_MS },
    ).matches;
  } catch {
    // info 超时/取消：建议属附加信息，失败不影响主结果
    return [];
  }
}
