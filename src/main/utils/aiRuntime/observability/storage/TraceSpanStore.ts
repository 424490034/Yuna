// info TraceSpanStore — 内存 span 存储，支持查询/清除/LRU 驱逐
// info 默认上限 50000 spans，超限时驱逐最老的已结束 trace（in-flight trace 绝不被驱逐）
// info 查询走 trace → span 覆盖索引与游标分页，避免全量扫描与大结果一次性物化

import type { SpanEntity } from '../traceCore/types/config';
import { TraceSpanIndex } from './TraceSpanIndex';
import type {
  TraceSpanMeta,
  TraceSpanPage,
  TraceSpanPageQuery,
  TraceSpanQuery,
} from './TraceSpanStoreTypes';

// info 默认 span 上限 — 超限时驱逐最老已结束 trace，in-flight trace 不驱逐
const DEFAULT_MAX_SPANS = 50_000;

export class TraceSpanStore {
  // info traceId → 元信息映射
  private readonly traceMeta = new Map<string, TraceSpanMeta>();
  // info spanId → SpanEntity 映射
  private readonly spans = new Map<string, SpanEntity>();
  // info trace → span 覆盖索引（有序条目 + 存活计数）
  private readonly index = new TraceSpanIndex();
  // info topicId → Set<traceId> 索引 — 用于按会话定位 trace，避免全量扫描
  private readonly topicTraceIds = new Map<string, Set<string>>();
  // info traceId → recency 序号 — 值越小越老，每次 setSpan 时递增
  private readonly traceOrder = new Map<string, number>();
  // info 全局递增序号（索引插入与 recency 共用）
  private orderSeq = 0;

  constructor(private readonly maxSpans = DEFAULT_MAX_SPANS) {}

  // info 注册 trace 元信息 — 合并已有信息（不覆盖非空字段）
  registerTraceMeta(traceId: string, meta: TraceSpanMeta): void {
    const current = this.traceMeta.get(traceId) ?? {};
    const next: TraceSpanMeta = {
      topicId: meta.topicId ?? current.topicId,
      modelName: meta.modelName ?? current.modelName,
    };
    this.traceMeta.set(traceId, next);
    if (next.topicId) {
      this.trackTopicTrace(next.topicId, traceId);
    }
  }

  // info 获取 trace 元信息
  getTraceMeta(traceId: string): TraceSpanMeta | undefined {
    return this.traceMeta.get(traceId);
  }

  // info 获取 topic 下的所有 traceId（有界查询，limit 缺省不限制）
  getTraceIdsByTopic(topicId: string, limit?: number): string[] {
    if (limit !== undefined && limit <= 0) {
      return [];
    }
    const ids = this.topicTraceIds.get(topicId);
    if (!ids || ids.size === 0) {
      return [];
    }
    const result: string[] = [];
    for (const traceId of ids) {
      result.push(traceId);
      if (limit !== undefined && result.length >= limit) break;
    }
    return result;
  }

  // info 获取单个 span
  getSpan(spanId: string): SpanEntity | undefined {
    return this.spans.get(spanId);
  }

  // info 设置 span — 更新索引和元信息，触发驱逐检查
  setSpan(span: SpanEntity): void {
    const previous = this.spans.get(span.id);
    if (previous && previous.traceId !== span.traceId) {
      this.removeSpan(previous);
    }
    const indexed = this.index.has(span.id);
    this.spans.set(span.id, span);
    if (span.traceId) {
      if (!indexed) {
        this.index.add(span.traceId, span.id, this.orderSeq);
      }
      this.orderSeq += 1;
      this.traceOrder.set(span.traceId, this.orderSeq);
      this.orderSeq += 1;
    }
    if (span.traceId && (span.topicId || span.modelName)) {
      this.registerTraceMeta(span.traceId, {
        topicId: span.topicId,
        modelName: span.modelName,
      });
    }
    this.enforceSpanLimit();
  }

  // info 删除单个 span
  deleteSpan(spanId: string): void {
    const span = this.spans.get(spanId);
    if (span) this.removeSpan(span);
  }

  // info 查询 spans — 旧入口，等价于无游标分页
  getSpans(query: TraceSpanQuery): SpanEntity[] {
    return this.getSpanPage(query).spans;
  }

  // info 游标分页查询 — 按 trace 索引有序遍历，仅物化本页结果
  getSpanPage(query: TraceSpanPageQuery): TraceSpanPage {
    if (query.limit !== undefined && query.limit <= 0) {
      return { spans: [], nextCursor: null, hasMore: false };
    }
    const entries = this.index.entriesOf(query.traceId);
    const start = this.index.firstIndexAfter(query.traceId, query.cursor);
    const spans: SpanEntity[] = [];
    let nextCursor: number | null = query.cursor ?? null;
    for (let position = start; position < entries.length; position += 1) {
      const entry = entries[position];
      if (entry.deleted) continue;
      const span = this.spans.get(entry.id);
      if (!span || !this.matchesQuery(span, query)) continue;
      if (query.limit !== undefined && spans.length >= query.limit) {
        return { spans, nextCursor, hasMore: true };
      }
      spans.push(span);
      nextCursor = entry.seq;
    }
    return { spans, nextCursor, hasMore: false };
  }

  // info 清空所有 span 和元信息
  clear(): void {
    this.spans.clear();
    this.traceMeta.clear();
    this.index.clear();
    this.topicTraceIds.clear();
    this.traceOrder.clear();
  }

  // info 清空指定 trace 的所有 span（可按模型名限定）
  clearTrace(traceId: string, modelName?: string): void {
    const entries = [...this.index.entriesOf(traceId)];
    for (const entry of entries) {
      const span = this.spans.get(entry.id);
      if (!span) continue;
      if (span.traceId === traceId && this.matchesModel(span, modelName, false)) {
        this.removeSpan(span);
      }
    }
    if (!modelName) {
      const meta = this.traceMeta.get(traceId);
      if (meta?.topicId) {
        this.untrackTopicTrace(meta.topicId, traceId);
      }
      this.traceMeta.delete(traceId);
      this.index.drop(traceId);
      this.traceOrder.delete(traceId);
    }
  }

  // info 删除一组指定 id 的 span（如 flush 后清除已持久化的 span）
  clearSpans(ids: string[]): void {
    for (const id of ids) {
      const span = this.spans.get(id);
      if (span) this.removeSpan(span);
    }
  }

  // info 删除 span 并同步索引/recency
  private removeSpan(span: SpanEntity): void {
    this.spans.delete(span.id);
    if (!span.traceId) return;
    const removed = this.index.remove(span.id);
    if (removed?.empty) {
      this.traceOrder.delete(removed.traceId);
    }
  }

  // info 驱逐最老的已结束 trace，直到 span 总数在上限内
  // info in-flight trace 被跳过，避免流式 span 中途丢失
  private enforceSpanLimit(): void {
    while (this.spans.size > this.maxSpans) {
      const victim = this.oldestEndedTraceId();
      if (!victim) break;
      this.clearTrace(victim);
      this.traceOrder.delete(victim);
    }
  }

  // info 查找最老的已结束 traceId（只遍历存活索引条目）
  private oldestEndedTraceId(): string | undefined {
    let oldestTraceId: string | undefined;
    let oldestOrder = Number.POSITIVE_INFINITY;
    for (const traceId of this.index.traceIds()) {
      if (this.index.liveCount(traceId) === 0) continue;
      let allEnded = true;
      for (const entry of this.index.entriesOf(traceId)) {
        if (entry.deleted) continue;
        if (!this.spans.get(entry.id)?.isEnd) {
          allEnded = false;
          break;
        }
      }
      if (!allEnded) continue;
      const order = this.traceOrder.get(traceId) ?? Number.POSITIVE_INFINITY;
      if (order < oldestOrder) {
        oldestOrder = order;
        oldestTraceId = traceId;
      }
    }
    return oldestTraceId;
  }

  // info 记录 topic → trace 关联
  private trackTopicTrace(topicId: string, traceId: string): void {
    let traceIds = this.topicTraceIds.get(topicId);
    if (!traceIds) {
      traceIds = new Set<string>();
      this.topicTraceIds.set(topicId, traceIds);
    }
    traceIds.add(traceId);
  }

  // info 移除 topic → trace 关联，空集合时清理键
  private untrackTopicTrace(topicId: string, traceId: string): void {
    const traceIds = this.topicTraceIds.get(topicId);
    if (!traceIds) return;
    traceIds.delete(traceId);
    if (traceIds.size === 0) {
      this.topicTraceIds.delete(topicId);
    }
  }

  // info 判断 span 是否匹配查询条件
  private matchesQuery(span: SpanEntity, query: TraceSpanQuery): boolean {
    return (
      span.traceId === query.traceId &&
      (!query.topicId || span.topicId === query.topicId) &&
      this.matchesModel(span, query.modelName, true)
    );
  }

  // info 判断 span 是否匹配模型名
  // info includeUnmodelled=true 时未指定模型名的 span 也匹配
  private matchesModel(span: SpanEntity, modelName?: string, includeUnmodelled = true): boolean {
    return !modelName || span.modelName === modelName || (includeUnmodelled && !span.modelName);
  }
}
