// info TraceSpanStore 查询与分页类型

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

// info 游标分页查询条件（cursor 为上一页返回的 nextCursor）
export interface TraceSpanPageQuery extends TraceSpanQuery {
  // info 分页游标（单调递增插入序号）
  cursor?: number;
}

// info 分页查询结果
export interface TraceSpanPage {
  // info 本页 span
  spans: SpanEntity[];
  // info 下一页游标（无更多数据时保持末条游标或 null）
  nextCursor: number | null;
  // info 是否还有更多匹配数据
  hasMore: boolean;
}
