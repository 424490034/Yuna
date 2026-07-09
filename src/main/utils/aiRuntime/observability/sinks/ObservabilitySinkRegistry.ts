// info ObservabilitySinkRegistry — 可观测性 sink 注册中心
// info 多 sink 注册 + 错误隔离（单个 sink 失败不影响其他）
// info 对齐 cherry-studio sinks/ObservabilitySinkRegistry.ts
// info 差异：
// info   - 不自动注册 localTraceWindowSink（阶段6 由主进程手动注册）
// info   - 移除 writeRawOtlpPayload / writeSpanEvent（Claude Code OTLP 路径专用，yuan-platform 无此集成）
// info   - ObservabilitySink 接口分离到独立文件 ObservabilitySink.ts（与 cherry-studio 保持一致）

import { aiLogger } from '../../../logger';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';

import type { SpanEntity } from '../traceCore/types/config';
import type { ObservabilitySink, TraceMeta } from './ObservabilitySink';

// info 重新导出接口和类型，便于外部从统一入口 import
export type { ObservabilitySink, TraceMeta } from './ObservabilitySink';

// info sink 注册中心实现
class ObservabilitySinkRegistryImpl {
  // info 已注册的 sink — 按 id 去重
  private readonly sinks = new Map<string, ObservabilitySink>();

  // info 注册一个 sink — 相同 id 覆盖
  // info Y14 修复：重复注册相同 id 时发出告警，便于发现潜在的双重注册 bug
  register(sink: ObservabilitySink): void {
    const existing = this.sinks.get(sink.id);
    if (existing && existing !== sink) {
      aiLogger.warn(
        `[ObservabilitySinkRegistry] sink id="${sink.id}" 重复注册 — 旧实例将被覆盖`,
        {
          oldConstructor: existing.constructor.name,
          newConstructor: sink.constructor.name,
        },
      );
    }
    this.sinks.set(sink.id, sink);
  }

  // info 获取所有已注册的 sink
  getAll(): ObservabilitySink[] {
    return [...this.sinks.values()];
  }

  // info 分派 registerTraceMeta 到所有 sink
  registerTraceMeta(traceId: string, meta: TraceMeta): void {
    for (const sink of this.sinks.values()) {
      this.callSink(sink, 'registerTraceMeta', () => sink.registerTraceMeta?.(traceId, meta));
    }
  }

  // info 分派 writeReadableSpans 到所有 sink
  writeReadableSpans(spans: ReadableSpan[]): void {
    for (const sink of this.sinks.values()) {
      this.callSink(sink, 'writeReadableSpans', () => sink.writeReadableSpans?.(spans));
    }
  }

  // info 分派 writeSpanEntity 到所有 sink
  writeSpanEntity(span: SpanEntity): void {
    for (const sink of this.sinks.values()) {
      this.callSink(sink, 'writeSpanEntity', () => sink.writeSpanEntity?.(span));
    }
  }

  // info 调用 sink 方法 — 同步/异步错误隔离
  // info 单个 sink 失败绝不影响其他 sink 或真实 AI 流式路径
  private callSink(
    sink: ObservabilitySink,
    operation: string,
    fn: () => void | Promise<void> | undefined,
  ): void {
    try {
      const result = fn();
      // info 异步结果 — catch 并记录
      if (result && typeof result.catch === 'function') {
        void result.catch((err) => {
          aiLogger.warn(`[ObservabilitySinkRegistry] sink ${sink.id} ${operation} 失败`, err as Error);
        });
      }
    } catch (err) {
      aiLogger.warn(`[ObservabilitySinkRegistry] sink ${sink.id} ${operation} 失败`, err as Error);
    }
  }
}

// info 全局单例 — 供 adapters / runtime 共享
// info 阶段6 主进程启动时注册 LocalTraceWindowSink
export const observabilitySinks = new ObservabilitySinkRegistryImpl();
