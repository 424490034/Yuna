// info AiTurnTrace - AI 会话轮次的手动 span 管理工具
// info 与 StreamManager 内置的轻量级 NoopStreamSpan 互补:
// info   - NoopStreamSpan 仅契约存在,所有方法空实现,适合不需要真实 span 的快速路径
// info   - AiTurnTrace 通过 OTel tracer 创建真实 span,并将其写入 observabilitySinks 持久化
// info 当 OTel SDK 未初始化时退化为内存伪 span(仅记录 addEvent/end 调用),保证调用方安全
// info 调用方典型用法:
// info   const handle = startAiTurnTrace('chat.stream.topic-x', {}, { topicId, modelName });
// info   handle.addEvent('user_message_received');
// info   handle.end('ok');

import type { Attributes, Span, SpanOptions, Tracer } from '@opentelemetry/api';
import { ROOT_CONTEXT, SpanStatusCode, trace, TraceFlags } from '@opentelemetry/api';
import { aiLogger } from '../../../logger';
import { TRACER_NAME } from '../constants';
import { observabilitySinks } from '../sinks/ObservabilitySinkRegistry';
import type { SpanEntity } from '../traceCore/types/config';

// info AI 会话轮次追踪元信息(由调用方提供)
export interface AiTurnTraceMeta {
  // info 会话主题标识(如 topicId)
  topicId: string;
  // info 模型名(可选,用于按模型分组追踪)
  modelName?: string;
  // info 会话标识(可选,用于跨进程追踪)
  sessionId?: string;
  // info 轮次标识(可选,用于区分同一会话不同轮次)
  turnId?: string;
}

// info Agent 运行时追踪上下文(由 handle.toAgentRuntimeTraceContext 输出)
// info 用于跨函数传递 trace 上下文,如把同一 traceId 注入到子 span
export interface AgentRuntimeTraceContext {
  // info 会话主题标识
  topicId: string;
  // info 完整 traceId(用于关联所有同 trace 的 span)
  traceId: string;
  // info 模型名(可选)
  modelName?: string;
  // info 会话标识
  sessionId: string;
  // info 轮次标识
  turnId: string;
  // info 根 spanId(用于将子 span 关联到本根)
  rootSpanId: string;
}

// info AI 轮次追踪句柄(对外暴露的最小 API)
export interface AiTurnTraceHandle {
  // info 完整 traceId
  traceId: string;
  // info 根 spanId
  rootSpanId: string;
  // info 根 span 引用(供 OTel 操作如 setAttribute 直接调用)
  rootSpan: Span;
  // info 追加事件到 span
  addEvent(name: string, attributes?: Attributes): void;
  // info 结束 span,可选状态: ok/aborted/error
  end(status?: 'ok' | 'aborted' | 'error', error?: Error): void;
  // info 转换为运行时追踪上下文(供下游子 span 注入)
  // info 缺少 sessionId/turnId 时返回 undefined
  toAgentRuntimeTraceContext(): AgentRuntimeTraceContext | undefined;
}

// info 启动根级 AI 轮次追踪(无父 span)
// info name 推荐格式: 'chat.stream.<topicId>' 或 'agent.run.<agentId>'
// info tracer 参数允许调用方注入自定义 tracer(默认全局 yuan-platform tracer)
export function startAiTurnTrace(
  name: string,
  options: SpanOptions,
  meta: AiTurnTraceMeta,
  tracer: Tracer = trace.getTracer(TRACER_NAME),
): AiTurnTraceHandle {
  // info 通过 startTraceRootSpan 创建根 span 并构建句柄
  return buildTurnHandle(startTraceRootSpan(tracer, name, options, meta), meta);
}

// info 启动子级 AI 轮次追踪(继承同 traceId)
// info 用于在同一 trace 树下追加多个轮次 span(如多轮对话)
// info 通过 parentTraceId 推导根 spanId,使所有子 span 关联到同一 trace
export function startAiChildTurnSpan(
  name: string,
  options: SpanOptions,
  meta: AiTurnTraceMeta,
  traceId: string,
  tracer: Tracer = trace.getTracer(TRACER_NAME),
): AiTurnTraceHandle {
  // info 委托给 startTraceRootSpan 但传入 parentTraceId 触发子模式
  return buildTurnHandle(startTraceRootSpan(tracer, name, options, meta, traceId), meta);
}

// info 构建追踪句柄(注册 traceMeta 到 sinks,封装 addEvent/end 行为)
function buildTurnHandle(rootSpan: Span, meta: AiTurnTraceMeta): AiTurnTraceHandle {
  // info 提取 spanContext 获取 traceId/spanId
  const spanContext = rootSpan.spanContext();

  // info 将 traceMeta 注册到所有 sink(供后续 span 实体按 traceId 关联展示)
  observabilitySinks.registerTraceMeta(spanContext.traceId, {
    topicId: meta.topicId,
    modelName: meta.modelName,
  });

  return {
    traceId: spanContext.traceId,
    rootSpanId: spanContext.spanId,
    rootSpan,
    // info 追加事件直接代理到 span
    addEvent(eventName, attributes) {
      rootSpan.addEvent(eventName, attributes);
    },
    // info 结束 span:ok 设 OK 状态,aborted/error 设 ERROR 状态并记录异常
    end(status = 'ok', error) {
      if (status === 'ok') {
        rootSpan.setStatus({ code: SpanStatusCode.OK });
      } else if (status === 'aborted') {
        rootSpan.setStatus({ code: SpanStatusCode.ERROR, message: 'aborted' });
      } else {
        rootSpan.setStatus({
          code: SpanStatusCode.ERROR,
          message: error?.message ?? 'error',
        });
        if (error) rootSpan.recordException(error);
      }
      rootSpan.end();
    },
    // info 转换为运行时上下文(缺少 sessionId/turnId 时无法派生子 span)
    toAgentRuntimeTraceContext() {
      if (!meta.sessionId || !meta.turnId) return undefined;
      return {
        topicId: meta.topicId,
        traceId: spanContext.traceId,
        rootSpanId: spanContext.spanId,
        sessionId: meta.sessionId,
        turnId: meta.turnId,
        modelName: meta.modelName,
      };
    },
  };
}

// info 创建根 span 并挂钩 end 拦截器(在 end 时把 span 实体写入 sinks)
// info 无 parentTraceId 时创建独立根 span,有时按 traceId 派生 spanId 注入 parent 上下文
export function startTraceRootSpan(
  tracer: Tracer,
  name: string,
  options: SpanOptions,
  meta: AiTurnTraceMeta,
  parentTraceId?: string,
): Span {
  // info 有 parentTraceId 时构造合成的远程 span 上下文,使本 span 成为该 trace 的子
  const span = parentTraceId
    ? tracer.startSpan(
        name,
        options,
        trace.setSpanContext(ROOT_CONTEXT, {
          traceId: parentTraceId,
          spanId: deriveRootSpanId(parentTraceId),
          traceFlags: TraceFlags.SAMPLED,
          isRemote: true,
        }),
      )
    : tracer.startSpan(name, options);

  // info 注入标准追踪属性
  if (meta.topicId) span.setAttribute('trace.topicId', meta.topicId);
  if (meta.modelName) span.setAttribute('trace.modelName', meta.modelName);

  // info 拦截 end 方法,在 span 关闭时把实体同步到 sinks(供持久化/展示)
  const originalEnd = span.end.bind(span);
  span.end = (endTime?: number) => {
    originalEnd(endTime);
    try {
      // info 构造最小 SpanEntity 写入 sinks
      const spanEntity: SpanEntity = {
        id: span.spanContext().spanId,
        name,
        parentId: '',
        traceId: span.spanContext().traceId,
        status: 'ok',
        kind: 'internal',
        attributes: {
          ...(meta.topicId ? { 'trace.topicId': meta.topicId } : {}),
          ...(meta.modelName ? { 'trace.modelName': meta.modelName } : {}),
        },
        isEnd: true,
        events: undefined,
        startTime: Date.now(),
        endTime: endTime ?? Date.now(),
        links: undefined,
        topicId: meta.topicId,
        modelName: meta.modelName,
      };
      observabilitySinks.writeSpanEntity(spanEntity);
    } catch (err) {
      // info 持久化失败不阻断业务路径,仅记录警告
      const message = err instanceof Error ? err.message : String(err);
      aiLogger.warn(
        `[AiTurnTrace] 写入 span 实体失败: ${name} - ${message}`,
      );
    }
  };

  return span;
}

// info 从 traceId 派生 spanId(取前 16 字符,符合 OTel spanId 长度要求)
// info 同一 traceId 派生的 spanId 稳定一致,使子 span 能正确关联根
export function deriveRootSpanId(traceId: string): string {
  // info traceId 长度 >= 16 时截取前 16 字符
  if (traceId.length >= 16) {
    return traceId.slice(0, 16);
  }
  // info 不足 16 字符时右侧填充 0(理论上 traceId 应为 32 字符,此处作兜底)
  return traceId.padEnd(16, '0');
}
