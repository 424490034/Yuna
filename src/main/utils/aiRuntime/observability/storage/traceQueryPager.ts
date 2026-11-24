// info traceQueryPager — 历史 + 实时 span 的有界分页合并
// info 按历史文件顺序优先、实时新增追加尾部；实时同 id 覆盖历史记录
// info 只物化当前页，游标使用 span id，跨页追加数据不产生重复

import type { SpanEntity } from '../traceCore/types/config';

// info 分页查询选项
export interface TraceSpanPageOptions {
  // info 本页条数上限（缺省不限制）
  limit?: number;
  // info 上一页返回的 nextCursor
  cursor?: string;
}

// info 分页查询结果
export interface TraceSpanPage {
  // info 本页 span
  spans: SpanEntity[];
  // info 下一页游标
  nextCursor: string | null;
  // info 是否还有更多匹配数据
  hasMore: boolean;
}

// info 分页合并入参
export interface CollectSpanPageParams {
  // info 会话标识
  topicId: string;
  // info trace ID
  traceId: string;
  // info 内存实时 span（插入顺序）
  live: SpanEntity[];
  // info 历史 span 流
  history: AsyncIterable<SpanEntity>;
  // info 分页选项
  options?: TraceSpanPageOptions;
}

// info 空页常量
const EMPTY_PAGE: TraceSpanPage = { spans: [], nextCursor: null, hasMore: false };

// info 合并历史与实时 span 并截取单页
export async function collectSpanPage(params: CollectSpanPageParams): Promise<TraceSpanPage> {
  const { topicId, traceId, live, history, options } = params;
  const limit = options?.limit;
  const cursor = options?.cursor;
  if (limit !== undefined && limit <= 0) return EMPTY_PAGE;

  const liveById = new Map<string, SpanEntity>(
    live.map((span): [string, SpanEntity] => [span.id, span]),
  );
  const historyIds = new Set<string>();
  const spans: SpanEntity[] = [];
  let passedCursor = cursor === undefined;
  let cursorFound = cursor === undefined;
  let nextCursor: string | null = null;
  let hasMore = false;
  let stoppedAtLimit = false;

  try {
    for await (const span of history) {
      // info 防御跨 trace 数据混入与历史重复 id
      if (span.topicId !== topicId || span.traceId !== traceId) continue;
      if (historyIds.has(span.id)) continue;
      historyIds.add(span.id);
      const merged = liveById.get(span.id) ?? span;
      if (!passedCursor) {
        if (span.id === cursor) {
          passedCursor = true;
          cursorFound = true;
        }
        continue;
      }
      if (limit !== undefined && spans.length >= limit) {
        // info 已确认存在下一条匹配 — 后续实时项留到下一页处理，避免重复
        hasMore = true;
        stoppedAtLimit = true;
        break;
      }
      spans.push(merged);
      nextCursor = merged.id;
    }
  } catch {
    // info 历史读取失败时降级为仅返回内存实时数据
  }

  if (!stoppedAtLimit) {
    for (const span of live) {
      if (historyIds.has(span.id)) continue;
      if (!passedCursor) {
        if (span.id === cursor) {
          passedCursor = true;
          cursorFound = true;
        }
        continue;
      }
      if (limit !== undefined && spans.length >= limit) {
        hasMore = true;
        break;
      }
      spans.push(span);
      nextCursor = span.id;
    }
  }

  // info 游标失效（文件被重写/清理）时返回空页，避免跨页重复
  if (cursor !== undefined && !cursorFound) return EMPTY_PAGE;
  return { spans, nextCursor: nextCursor ?? cursor ?? null, hasMore };
}
