// info LocalTraceWindowSink — 本地窗口 sink
// info 将 span 写入 TraceStorageService（内存 + NDJSON 持久化）
// info 对齐 cherry-studio storage/LocalTraceWindowSink.ts
// info 差异：去掉 application DI，改为构造注入 TraceStorageService 实例
// info 清理孤儿：移除 writeSpanEvent（Claude Code OTLP 路径专用，yuan-platform 无此集成）

import type { ObservabilitySink, TraceMeta } from '../sinks/ObservabilitySink';
import type { SpanEntity } from '../traceCore/types/config';
import type { TraceStorageService } from './TraceStorageService';

export class LocalTraceWindowSink implements ObservabilitySink {
  // info sink 唯一标识
  readonly id = 'localTraceWindow';

  // info 构造注入 TraceStorageService 实例
  constructor(private readonly storage: TraceStorageService) {}

  // info 注册 trace 元信息 — 关联 traceId 与 topicId
  registerTraceMeta(traceId: string, meta: TraceMeta): void {
    this.storage.setTopicId(traceId, meta.topicId);
  }

  // info 写入 SpanEntity 到存储
  writeSpanEntity(span: SpanEntity): void {
    this.storage.saveEntity(span);
  }
}
