// info TraceSpanStore — 内存 span 存储，支持查询/清除/LRU 驱逐
// info 默认上限 50000 spans，超限时驱逐最老的已结束 trace（in-flight trace 绝不被驱逐）

import type { SpanEntity } from '../traceCore/types/config';

// info trace 元信息
export interface TraceSpanMeta {
  // info 会话标识
  topicId?: string;
  // info 模型名称
  modelName?: string;
}

// info span 查询条件
export interface TraceSpanQuery {
  // info 会话标识
  topicId?: string;
  // info trace ID（必需）
  traceId: string;
  // info 模型名称
  modelName?: string;
  // info 返回条数上限（有界查询，缺省不限制）
  limit?: number;
}

// info 默认 span 上限 — 超限时驱逐最老的已结束 trace
// info in-flight trace 绝不被驱逐，避免流式 span 中途丢失
const DEFAULT_MAX_SPANS = 50_000;

export class TraceSpanStore {
  // info traceId → 元信息映射
  private readonly traceMeta = new Map<string, TraceSpanMeta>();
  // info spanId → SpanEntity 映射
  private readonly spans = new Map<string, SpanEntity>();
  // info traceId → Set<spanId> 索引 — 用于 O(span-count) 驱逐与按 trace 有界查询
  private readonly traceSpanIds = new Map<string, Set<string>>();
  // info topicId → Set<traceId> 索引 — 用于按会话定位 trace，避免全量扫描
  private readonly topicTraceIds = new Map<string, Set<string>>();
  // info traceId → recency 序号 — 值越小越老，每次 setSpan 时递增
  private readonly traceOrder = new Map<string, number>();
  // info 全局递增序号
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
    this.spans.set(span.id, span);
    if (span.traceId) {
      let ids = this.traceSpanIds.get(span.traceId);
      if (!ids) {
        ids = new Set<string>();
        this.traceSpanIds.set(span.traceId, ids);
      }
      ids.add(span.id);
      this.traceOrder.set(span.traceId, this.orderSeq++);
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
    this.spans.delete(spanId);
    if (span) this.untrackSpan(span.traceId, spanId);
  }

  // info 查询 spans — 按 traceId/topicId/modelName 过滤，支持条数上限
  // info 先按 traceId 索引限定候选集，再在候选集内过滤，避免全量 span 扫描
  getSpans(query: TraceSpanQuery): SpanEntity[] {
    if (query.limit !== undefined && query.limit <= 0) {
      return [];
    }
    const spanIds = this.traceSpanIds.get(query.traceId);
    if (!spanIds || spanIds.size === 0) {
      return [];
    }
    const result: SpanEntity[] = [];
    for (const spanId of spanIds) {
      const span = this.spans.get(spanId);
      if (!span || !this.matchesQuery(span, query)) continue;
      result.push(span);
      if (query.limit !== undefined && result.length >= query.limit) break;
    }
    return result;
  }

  // info 清空所有 span 和元信息
  clear(): void {
    this.spans.clear();
    this.traceMeta.clear();
    this.traceSpanIds.clear();
    this.topicTraceIds.clear();
    this.traceOrder.clear();
  }

  // info 清空指定 trace 的所有 span
  clearTrace(traceId: string, modelName?: string): void {
    for (const span of this.spans.values()) {
      if (span.traceId === traceId && this.matchesModel(span, modelName, false)) {
        this.spans.delete(span.id);
        this.untrackSpan(span.traceId, span.id);
      }
    }
    if (!modelName) {
      const meta = this.traceMeta.get(traceId);
      if (meta?.topicId) {
        this.untrackTopicTrace(meta.topicId, traceId);
      }
      this.traceMeta.delete(traceId);
    }
  }

  // info 删除一组指定 id 的 span（如 flush 后清除已持久化的 span）
  clearSpans(ids: string[]): void {
    for (const id of ids) {
      const span = this.spans.get(id);
      if (!span) continue;
      this.spans.delete(id);
      this.untrackSpan(span.traceId, span.id);
    }
  }

  // info 驱逐最老的已结束 trace，直到 span 总数在上限内
  // info "已结束" 指该 trace 的所有 span 的 isEnd 都为 true
  // info in-flight trace 被跳过，避免流式 span 中途丢失
  // info 无已结束 trace 时停止驱逐，允许临时超限
  private enforceSpanLimit(): void {
    while (this.spans.size > this.maxSpans) {
      const victim = this.oldestEndedTraceId();
      if (!victim) break;
      this.clearTrace(victim);
      this.traceOrder.delete(victim);
    }
  }

  // info 查找最老的已结束 traceId
  private oldestEndedTraceId(): string | undefined {
    let oldestTraceId: string | undefined;
    let oldestOrder = Number.POSITIVE_INFINITY;
    for (const [traceId, ids] of this.traceSpanIds) {
      if (ids.size === 0) continue;
      let allEnded = true;
      for (const spanId of ids) {
        if (!this.spans.get(spanId)?.isEnd) {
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

  // info 取消跟踪某个 span（从 trace 索引中移除）
  private untrackSpan(traceId: string, spanId: string): void {
    const ids = this.traceSpanIds.get(traceId);
    if (!ids) return;
    ids.delete(spanId);
    if (ids.size === 0) {
      this.traceSpanIds.delete(traceId);
      this.traceOrder.delete(traceId);
    }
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
