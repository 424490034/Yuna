// info DSH 追踪录制器 — 从 dsh 会话事件派生宿主侧子 span
// info dsh 在其自身子进程内执行 provider 调用，事件日志是唯一接缝：
// info step/start → assistant/message 为一次模型请求；
// info tool/call → tool/result 为一次工具执行；
// info compaction/start → compaction/end 为 agent 循环看不到的摘要请求
// info 全部挂在宿主的 per-session trace 根下

// info dsh-compaction-basic / dsh-llm-retry 的类型导入加载其 SessionEventMap 合并
import type {} from '@deepseek-ai/dsh-compaction-basic';
import type { ToolCallId, TokenUsage } from '@deepseek-ai/dsh-llm';
import type {} from '@deepseek-ai/dsh-llm-retry';
import type { SessionEvent, SessionEventMap } from '@deepseek-ai/dsh-session';
import type { ApprovalRequestId } from '@deepseek-ai/dsh-user-approval';
import type { Attributes, Span, SpanOptions } from '@opentelemetry/api';
import { ROOT_CONTEXT, SpanKind, SpanStatusCode, TraceFlags, trace } from '@opentelemetry/api';

import { aiLogger } from '../../../logger';
import type { AgentRuntimeTraceContext } from '../../observability';
import { TRACER_NAME } from '../../observability/constants';

const logger = aiLogger;

// info 等待 span 的工具调用（dsh 在审批门运行前就追加 tool/call，
// info 因此 span 从审批决策时刻起算 — 否则用户思考一分钟会被读作一分钟的工具执行）
interface PendingToolCall {
  // info 工具名
  name: string;
  // info 开始时刻
  startTime: number;
  // info 审批等待毫秒
  approvalWaitMs?: number;
}

// info 在宿主 trace 根下启动一个子 span（无上下文时返回 undefined）
function startAgentRuntimeChildSpan(
  context: AgentRuntimeTraceContext | undefined,
  name: string,
  kind: SpanKind,
  attributes: Attributes,
  options?: { startTime?: number },
): Span | undefined {
  if (!context) return undefined;
  const tracer = trace.getTracer(TRACER_NAME);
  const spanOptions: SpanOptions = { kind, ...(options?.startTime !== undefined ? { startTime: options.startTime } : {}) };
  // info 构造合成的远程父上下文，使本 span 关联到宿主 trace 根
  return tracer.startSpan(
    name,
    spanOptions,
    trace.setSpanContext(ROOT_CONTEXT, {
      traceId: context.traceId,
      spanId: context.rootSpanId,
      traceFlags: TraceFlags.SAMPLED,
      isRemote: true,
    }),
  ).setAttribute('trace.topicId', context.topicId).setAttributes(attributes);
}

// info 结束一个运行时子 span（设置状态）
function endAgentRuntimeSpan(span: Span, status: { code: SpanStatusCode; message?: string }): void {
  span.setStatus(
    status.code === SpanStatusCode.OK
      ? { code: SpanStatusCode.OK }
      : { code: SpanStatusCode.ERROR, message: status.message },
  );
  span.end();
}

// info DSH 追踪录制器类
export class DshTraceRecorder {
  // info `${turn}:${step}` → provider span
  private readonly stepSpans = new Map<string, Span>();
  // info 等待结果的工具调用
  private readonly pendingTools = new Map<ToolCallId, PendingToolCall>();
  // info approvalId → callId；approval/decided 只携带审批身份
  private readonly approvalCalls = new Map<ApprovalRequestId, ToolCallId>();
  // info 打开中的压缩 span
  private readonly compactionSpans = new Map<string, Span>();

  // info 构造函数（注入上下文获取器与路由信息）
  constructor(
    private readonly getContext: () => AgentRuntimeTraceContext | undefined,
    private readonly route: { provider: string; model: string },
  ) {}

  // info 处理一个 session 事件
  handleEvent(event: SessionEvent): void {
    switch (event.type) {
      case 'step/start':
        return this.startStepSpan(stepKey(event.data));
      case 'assistant/message':
        return this.endStepSpan(stepKey(event.data), event.data);
      case 'step/end':
        // info 模型请求失败的 step 不发射 assistant/message
        return this.failStepSpan(stepKey(event.data));
      case 'llm/retry':
        // info 重试发生在 step 内，span 覆盖全部尝试
        return this.recordRetry(stepKey(event.data), event.data);
      case 'tool/call':
        return this.trackToolCall(event.data);
      case 'approval/asked':
        return this.trackApprovalAsked(event.data);
      case 'approval/decided':
        return this.trackApprovalDecided(event.data);
      case 'tool/result':
        return this.endToolSpan(event.data);
      case 'compaction/start':
        return this.startCompactionSpan(event.data);
      case 'compaction/summary':
        return this.annotateCompactionSpan(event.data);
      case 'compaction/end':
        return this.endCompactionSpan(event.data);
      case 'turn/end':
        // info 独立压缩可存活超过轮次；仅 close() 结算那些
        return this.endTurnSpans('dsh 轮次已结束');
      default:
        return;
    }
  }

  // info 关闭录制器（结算全部打开 span）
  close(message: string): void {
    this.endTurnSpans(message);
    for (const span of this.compactionSpans.values()) endAgentRuntimeSpan(span, { code: SpanStatusCode.ERROR, message });
    this.compactionSpans.clear();
  }

  // info 结算轮次内全部 span
  private endTurnSpans(message: string): void {
    for (const span of this.stepSpans.values()) endAgentRuntimeSpan(span, { code: SpanStatusCode.ERROR, message });
    this.stepSpans.clear();
    for (const [toolCallId, pending] of this.pendingTools) {
      this.emitToolSpan(toolCallId, pending, { code: SpanStatusCode.ERROR, message });
    }
    this.pendingTools.clear();
    this.approvalCalls.clear();
  }

  // info 开启 step 的 provider span
  private startStepSpan(key: string): void {
    const previous = this.stepSpans.get(key);
    if (previous) endAgentRuntimeSpan(previous, { code: SpanStatusCode.ERROR, message: '重复的 dsh step start' });
    this.stepSpans.delete(key);
    const span = startAgentRuntimeChildSpan(this.getContext(), 'dsh.generate_content', SpanKind.CLIENT, {
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': this.route.provider,
      'gen_ai.request.model': this.route.model,
    });
    if (span) this.stepSpans.set(key, span);
  }

  // info 结束 step 的 provider span（成功路径）
  private endStepSpan(key: string, data: SessionEventMap['assistant/message']): void {
    const span = this.stepSpans.get(key);
    if (!span) return;
    this.stepSpans.delete(key);
    try {
      const responseModel = data.message.source.model?.trim();
      if (responseModel) span.setAttribute('gen_ai.response.model', responseModel);
      applyUsageAttributes(span, data.usage);
    } catch (error) {
      logger.warn(`[DshTrace] 注解 dsh provider span 失败: ${String(error)}`);
    }
    endAgentRuntimeSpan(span, { code: SpanStatusCode.OK });
  }

  // info step 无模型响应即失败
  private failStepSpan(key: string): void {
    const span = this.stepSpans.get(key);
    if (!span) return;
    this.stepSpans.delete(key);
    endAgentRuntimeSpan(span, { code: SpanStatusCode.ERROR, message: 'dsh step 结束但无模型响应' });
  }

  // info 失败尝试只在此留痕：step span 覆盖整个重试序列
  private recordRetry(key: string, data: SessionEventMap['llm/retry']): void {
    const span = this.stepSpans.get(key);
    if (!span) return;
    span.addEvent('llm.retry', {
      'yuan.retry.attempt': data.retry,
      'yuan.retry.delay_ms': data.delayMs,
      'error.type': data.failure.code,
    });
  }

  // info 记录工具调用为 pending（等待结果）
  private trackToolCall(data: SessionEventMap['tool/call']): void {
    if (this.pendingTools.has(data.callId)) return;
    this.pendingTools.set(data.callId, { name: data.name, startTime: Date.now() });
  }

  // info 记录审批请求
  private trackApprovalAsked(data: SessionEventMap['approval/asked']): void {
    if (data.callId === undefined || !this.pendingTools.has(data.callId)) return;
    this.approvalCalls.set(data.id, data.callId);
  }

  // info 审批决策时刻起算执行 — 在决策处重启 pending 调用的时钟
  private trackApprovalDecided(data: SessionEventMap['approval/decided']): void {
    const toolCallId = this.approvalCalls.get(data.id);
    if (toolCallId === undefined) return;
    this.approvalCalls.delete(data.id);
    const pending = this.pendingTools.get(toolCallId);
    if (!pending) return;
    const decidedAt = Date.now();
    this.pendingTools.set(toolCallId, {
      ...pending,
      startTime: decidedAt,
      approvalWaitMs: decidedAt - pending.startTime,
    });
  }

  // info 结束工具 span
  private endToolSpan(data: SessionEventMap['tool/result']): void {
    const block = data.message.content.find((entry) => entry.type === 'tool-result');
    if (!block) return;
    const pending = this.pendingTools.get(block.toolCallId);
    if (!pending) return;
    this.pendingTools.delete(block.toolCallId);
    const failed = data.error !== undefined || block.isError === true;
    this.emitToolSpan(
      block.toolCallId,
      pending,
      failed ? { code: SpanStatusCode.ERROR, message: `${pending.name} 失败` } : { code: SpanStatusCode.OK },
    );
  }

  // info 发射工具 span（以 pending.startTime 为开始时刻）
  private emitToolSpan(
    toolCallId: ToolCallId,
    pending: PendingToolCall,
    status: { code: SpanStatusCode; message?: string },
  ): void {
    const span = startAgentRuntimeChildSpan(
      this.getContext(),
      'dsh.execute_tool',
      SpanKind.INTERNAL,
      {
        'gen_ai.operation.name': 'execute_tool',
        'gen_ai.tool.name': pending.name,
        'gen_ai.tool.call.id': toolCallId,
        ...(pending.approvalWaitMs !== undefined ? { 'yuan.approval_wait_ms': pending.approvalWaitMs } : {}),
      },
      { startTime: pending.startTime },
    );
    if (span) endAgentRuntimeSpan(span, status);
  }

  // info 开启压缩 span（agent 循环看不到的摘要请求：无 step、无 assistant/message）
  private startCompactionSpan(data: SessionEventMap['compaction/start']): void {
    if (this.compactionSpans.has(data.compactionId)) return;
    const span = startAgentRuntimeChildSpan(this.getContext(), 'dsh.compact_context', SpanKind.CLIENT, {
      'gen_ai.operation.name': 'chat',
      'gen_ai.provider.name': this.route.provider,
      'gen_ai.request.model': this.route.model,
    });
    if (span) this.compactionSpans.set(data.compactionId, span);
  }

  // info 注解压缩 span
  private annotateCompactionSpan(data: SessionEventMap['compaction/summary']): void {
    const span = this.compactionSpans.get(data.compactionId);
    if (!span) return;
    try {
      if (data.provider) span.setAttribute('gen_ai.provider.name', data.provider);
      if (data.model) span.setAttribute('gen_ai.response.model', data.model);
      span.setAttribute('yuan.compaction_shadowed_tokens', data.shadowedTokenCount);
      applyUsageAttributes(span, data.usage);
    } catch (error) {
      logger.warn(`[DshTrace] 注解 dsh 压缩 span 失败: ${String(error)}`);
    }
  }

  // info 结束压缩 span
  private endCompactionSpan(data: SessionEventMap['compaction/end']): void {
    const span = this.compactionSpans.get(data.compactionId);
    if (!span) return;
    this.compactionSpans.delete(data.compactionId);
    endAgentRuntimeSpan(
      span,
      data.error ? { code: SpanStatusCode.ERROR, message: data.error } : { code: SpanStatusCode.OK },
    );
  }
}

// info 应用 usage 属性（dsh token 计数不相交：计费输入 = input + cacheRead + cacheWrite）
function applyUsageAttributes(span: Span, usage: TokenUsage | undefined): void {
  if (!usage) return;
  const cacheReadTokens = usage.cacheReadTokens ?? 0;
  const cacheWriteTokens = usage.cacheWriteTokens ?? 0;
  const attributes: Attributes = {
    'gen_ai.usage.input_tokens': usage.inputTokens + cacheReadTokens + cacheWriteTokens,
    'gen_ai.usage.output_tokens': usage.outputTokens,
    'gen_ai.usage.cache_read_tokens': cacheReadTokens,
    'gen_ai.usage.cache_write_tokens': cacheWriteTokens,
    ...(usage.reasoningTokens !== undefined ? { 'gen_ai.usage.reasoning_tokens': usage.reasoningTokens } : {}),
  };
  span.setAttributes(attributes);
}

// info step 键生成
function stepKey(data: { turn: number; step: number }): string {
  return `${data.turn}:${data.step}`;
}
