// info AdapterTracer — 包装 OTel tracer，使每个 AI SDK span 到达 observability sink
// info patch 每个 span 的 end() — 结束时通过 AiSdkSpanAdapter 转换并写入 sink
// info 仅用于 AI SDK telemetry（TD-003 后 yuan-platform 无手动 root span 路径）
// info 对齐 cherry-studio adapters/aiSdk/adapterTracer.ts
// info 差异：any 替换为精确类型（yuan-platform 禁止 any）
//
// info Y4/Y12 双写路径说明：
// info 本类包装的 inner tracer 来自 buildTelemetry 的 trace.getTracer(TRACER_NAME)
// info 当 NodeTraceService.init 已激活时，inner tracer 已注册全局 NodeTracerProvider
// info 因此 span.startSpan 会触发 CacheBatchSpanProcessor.onStart（SDK 路径写入）
// info span.end 会触发 CacheBatchSpanProcessor.onEnd（SDK 路径写入）+ 本类的 patch（patch 路径写入）
// info 同一 span 被双写——SDK 路径走 TraceStorageService.createSpan/endSpan，patch 路径走 saveEntity
// info 不会产生重复 span（saveEntity 内部 id 去重走 updateEntity 合并）

import { aiLogger } from '../../../../logger';
import type { Span, Tracer } from '@opentelemetry/api';

import { observabilitySinks } from '../../sinks/ObservabilitySinkRegistry';
import { AiSdkSpanAdapter } from './aiSdkSpanAdapter';

// info Y7 修复：span callback 类型守卫 — 类型安全地从 unknown 提取 callback
type SpanCallback = (span: Span) => unknown;

function isSpanCallback(value: unknown): value is SpanCallback {
  return typeof value === 'function';
}

export class AdapterTracer {
  // info 内部真实 tracer
  private readonly inner: Tracer;
  // info 会话标识
  private readonly topicId: string;
  // info 模型名称
  private readonly modelName?: string;

  constructor(inner: Tracer, topicId: string, modelName?: string) {
    this.inner = inner;
    this.topicId = topicId;
    this.modelName = modelName;
  }

  // info 包装 span — patch end() 以在结束时落盘
  private instrumentSpan(span: Span, name: string): Span {
    const originalEnd = span.end.bind(span);

    // info patch span.end — 结束时转换为 SpanEntity 并写入 sink
    type SpanEndTime = Parameters<Span['end']>[0];
    span.end = (endTime?: SpanEndTime) => {
      originalEnd(endTime);
      try {
        const spanEntity = AiSdkSpanAdapter.convertToSpanEntity({
          span,
          topicId: this.topicId,
          modelName: this.modelName,
        });
        observabilitySinks.writeSpanEntity(spanEntity);
      } catch (err) {
        aiLogger.warn(`[AdapterTracer] 落盘 span ${name} 失败`, err as Error);
      }
    };

    // info 注入 topicId/modelName 到 span attributes
    if (this.topicId) span.setAttribute('trace.topicId', this.topicId);
    if (this.modelName) span.setAttribute('trace.modelName', this.modelName);
    return span;
  }

  // info startSpan — 包装内部 tracer 的 startSpan
  startSpan: Tracer['startSpan'] = (name, options, context) => {
    const span = this.inner.startSpan(name, options, context);
    return this.instrumentSpan(span, name);
  };

  // info startActiveSpan — 包装内部 tracer 的 startActiveSpan
  // info AI SDK 只调用 (name, fn) / (name, options, fn) 重载；这里镜像所有重载以保证完整性
  // info Y7 修复：OTel Tracer['startActiveSpan'] 是重载函数，运行时拦截 callback 难以精确类型化
  // info 改进：用 type guard 替代直接 cast，明确标注不可避免的运行时双重断言
  startActiveSpan: Tracer['startActiveSpan'] = ((
    name: string,
    ...args: Array<unknown>
  ): unknown => {
    // info 查找 callback 参数
    const fnIndex = args.findIndex((a) => typeof a === 'function');
    if (fnIndex < 0) throw new Error('AdapterTracer.startActiveSpan: 未提供 callback');

    // info Y7 修复：用 type guard 替代 `as (span: Span) => unknown` 直接 cast
    const fnArg = args[fnIndex];
    if (!isSpanCallback(fnArg)) {
      throw new Error('AdapterTracer.startActiveSpan: callback 类型不匹配');
    }
    const fn = fnArg;

    const forwarded = [...args];
    forwarded[fnIndex] = (span: Span) => fn(this.instrumentSpan(span, name));

    // info Y7 修复：双重断言显式标记「运行时拦截，类型不可静态验证」
    // info Tracer['startActiveSpan'] 是重载函数，spread 调用必须用运行时签名调用
    const invoke = this.inner.startActiveSpan as unknown as (
      n: string,
      ...rest: Array<unknown>
    ) => unknown;
    return invoke(name, ...forwarded);
  }) as Tracer['startActiveSpan'];
}
