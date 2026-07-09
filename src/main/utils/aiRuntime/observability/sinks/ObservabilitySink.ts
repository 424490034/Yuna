// info ObservabilitySink — 可观测性 sink 接口定义
// info 对齐 cherry-studio sinks/ObservabilitySink.ts
// info 差异：移除 writeRawOtlpPayload / writeSpanEvent（Claude Code OTLP 路径专用，yuan-platform 无此集成）
// info 清理孤儿：保留 3 个被实际使用的方法

import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';

import type { SpanEntity } from '../traceCore/types/config';

// info trace 元信息
export interface TraceMeta {
  // info 会话标识
  topicId: string;
  // info 模型名称
  modelName?: string;
}

// info sink 接口 — 所有持久化/转发 sink 实现此接口
// info 方法全部可选 — sink 按需实现
// info 当前被使用的方法：registerTraceMeta / writeReadableSpans / writeSpanEntity
export interface ObservabilitySink {
  // info sink 唯一标识（用于去重）
  readonly id: string;
  // info 注册 trace 元信息
  registerTraceMeta?(traceId: string, meta: TraceMeta): void | Promise<void>;
  // info 写入 ReadableSpan 数组（OTel SDK 路径）
  writeReadableSpans?(spans: ReadableSpan[]): void | Promise<void>;
  // info 写入 SpanEntity（AdapterTracer patch span.end 路径）
  writeSpanEntity?(span: SpanEntity): void | Promise<void>;
}
