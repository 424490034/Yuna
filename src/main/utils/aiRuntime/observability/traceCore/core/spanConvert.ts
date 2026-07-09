import { SpanKind, SpanStatusCode } from '@opentelemetry/api'
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base'

import type { SpanEntity } from '../types/config'

// info convertSpanToSpanEntity — 将 ReadableSpan 转换为 SpanEntity
// info Y2 修复：移除 as SpanEntity cast，endTime 用 null 替代 undefined 匹配类型定义
// info isEnd 从 OTel ended 标志派生（in-flight span 由调用方覆盖为 false）
// info Y2 延伸：modelName 用 type guard 替代 as string | undefined 断言
export function convertSpanToSpanEntity(span: ReadableSpan): SpanEntity {
  // info type guard — 仅字符串类型作为 modelName，其他类型（数字/数组/对象）忽略
  const rawModelName = span.attributes?.modelName
  const modelName = typeof rawModelName === 'string' ? rawModelName : undefined

  return {
    id: span.spanContext().spanId,
    traceId: span.spanContext().traceId,
    parentId: span.parentSpanContext?.spanId || '',
    name: span.name,
    startTime: span.startTime[0] * 1e3 + Math.floor(span.startTime[1] / 1e6),
    endTime: span.endTime ? span.endTime[0] * 1e3 + Math.floor(span.endTime[1] / 1e6) : null,
    isEnd: span.ended,
    attributes: { ...span.attributes },
    status: SpanStatusCode[span.status.code],
    events: span.events,
    kind: SpanKind[span.kind],
    links: span.links,
    modelName,
  }
}
