// info DSH 流适配器 — 将 dsh session.event 信封翻译为 yuan 的 UIMessageChunk 与连接回调
// info 仅映射 content/tool/usage 面；turn 生命周期（turn/end → turn-complete/error、resume token）由连接层通过 sink 回调处理
// info 事件类型为 dsh 的 SessionEvent 联合（连接的 wire 边界处一次性断言）；
// info 联合通过 declaration merging 扩展，未知类型落入 default 分支
//
// info 映射规则：
// info - assistant/chunk block-start/deltas/block-end → text 与 reasoning 块
// info - tool/call → tool-input-start + tool-input-available（原始 JSON 参数防御性解析）
// info - tool/result → tool-output-available / tool-output-error
// info - 终态 usage → 单次 provider 尝试记账；assistant/message → 成功轮次元数据
// info - turn/end → 携带 wire reason 的 sink 回调
// info - compaction/start|summary|end → 宿主压缩运行时事件（经 sink）
// info - llm/retry / llm/retry-started → 失败尝试记账与重试计时
// info - 无宿主开启轮次的内容 → 自主轮次生命周期（goal 轮次）
// info dsh-compaction-basic / dsh-llm-retry / dsh-plan-mode 的类型导入加载其 SessionEventMap 合并

import type { AssistantStreamFrame } from '@deepseek-ai/dsh-agent';
import type {} from '@deepseek-ai/dsh-compaction-basic';
import type { ContentBlock, StreamChunk, TokenUsage, ToolCallId } from '@deepseek-ai/dsh-llm';
import type {} from '@deepseek-ai/dsh-llm-retry';
import type {} from '@deepseek-ai/dsh-plan-mode';
import type { SessionEvent, SessionEventMap, TurnEndReason } from '@deepseek-ai/dsh-session';
import type { UIMessageChunk } from 'ai';

import { AGENT_RUNTIME_CAPABILITIES } from '../../../../../shared/ai/agentRuntimeCapabilities';
import { parseFunctionCallToolName } from '../../../../../shared/ai/tools/mcpToolName';
import type { CompactionAnchorData } from '../shared/types';

// info dsh transport 标签（渲染层 tool-part 路由消费）
export const DSH_TRANSPORT = AGENT_RUNTIME_CAPABILITIES.dsh.transport;

// info 单次调用指标
export interface DshInvocationMetrics {
  // info 首 token 耗时（毫秒）
  timeFirstTokenMs?: number;
  // info 完成耗时（毫秒）
  timeCompletionMs: number;
  // info 思考耗时（毫秒）
  timeThinkingMs?: number;
}

// info dsh 压缩运行时事件（对应 RuntimeEventExt 的压缩三类）
export type DshCompactionRuntimeEvent =
  | { type: 'compaction-start'; data: { trigger: 'manual' | 'auto' } }
  | { type: 'compaction-error'; data: { error: unknown } }
  | { type: 'compaction-complete'; data: CompactionAnchorData & { startedAt?: string; phase?: string } };

// info 流 sink 接口（连接层实现）
export interface DshStreamSink {
  // info 推入一个 UIMessageChunk
  enqueue(chunk: UIMessageChunk): void;
  // info 单次 provider 尝试的 token 记账；连接层持有调用记录
  onAssistantUsage(info: {
    turn: number;
    seq: number;
    usage: TokenUsage;
    model?: string;
    metrics?: DshInvocationMetrics;
  }): void;
  // info 轮次结束回调
  onTurnEnd(reason: TurnEndReason): void;
  // info 一次已调度的 provider 重试（llm/retry）；内容恢复时宿主清除状态
  onApiRetry(retry: {
    attempt: number;
    maxRetries: number;
    retryDelayMs: number;
    errorStatus: number | null;
    errorCategory: string;
  }): void;
  // info 压缩生命周期（compaction/start|end）映射为宿主运行时事件
  onCompaction(event: DshCompactionRuntimeEvent): void;
  // info 运行时自主开启的轮次（goal 轮次）：started 在该轮第一个 chunk 前触发，
  // info finished 在其 onTurnEnd 前触发 — 宿主开启/结算一个只收流
  onAutonomousTurnState(state: 'started' | 'finished'): void;
  // info 已提交的 plan/mode 状态（最后一次生效）。批准退出后为 false —
  // info 连接层需重新打开其策略（宿主存储的模式不会被改写）
  onPlanMode(active: boolean): void;
}

// info 构造工具的 providerMetadata（透传 MCP 身份供渲染层路由）
function toolProviderMetadata(toolName: string, extra: Record<string, unknown> = {}) {
  // info 桥接的 MCP 工具保持 mcp__server__tool wire 名；报告其后的 MCP 身份，
  // info 让渲染层把它们路由到与 Claude Code MCP 结果相同的卡片
  const mcp = parseFunctionCallToolName(toolName);
  return {
    'dsh-agent': {
      transport: DSH_TRANSPORT,
      tool: mcp
        ? { type: 'mcp', name: mcp.toolPart, serverId: mcp.serverPart, serverName: mcp.serverPart }
        : { type: 'builtin', name: toolName },
      ...extra,
    },
  };
}

// info DSH 流适配器类
export class DshStreamAdapter {
  // info 当 assistant/chunk 落在新 (turn, step) 对时递增，
  // info 保证一个工具循环中多次模型调用的 content-part id 唯一（dsh 按 step 重置 block 索引）
  private turnSeq = 0;
  // info 上一个 step 键
  private lastStepKey?: string;
  // info 当前 step 的打开流块（block 索引 → 类型）
  private readonly openBlocks = new Map<number, 'text' | 'reasoning'>();
  // info callId → toolName；tool/result 只携带关联 id
  private readonly startedTools = new Map<string, string>();
  // info 当前轮次的运行 token 累计 — 一个宿主轮次跨越 N 次模型调用，
  // info message-metadata 为 last-wins，因此发射运行总和
  private turnUsage = emptyTurnUsage();
  // info 每 step 的 provider 调用计时（事件到达时刻测量，含 ~ms 级 stdio 转发延迟）
  private stepStartedAt?: number;
  // info 首 token 时刻
  private firstTokenAt?: number;
  // info 思考累计毫秒
  private thinkingMs = 0;
  // info reasoning 块开启时刻（block 索引 → 时间戳）
  private readonly reasoningOpenedAt = new Map<number, number>();
  // info 终态 usage 先于 assistant/message 或 retry/失败边界到达
  private pendingProviderUsage?: {
    turn: number;
    step: number;
    seq: number;
    usage: TokenUsage;
    metrics?: DshInvocationMetrics;
  };
  // info 打开中的压缩折叠（compactionId → 状态）— dsh 的锁保证每个 start 配对一个 end
  private readonly activeCompactions = new Map<
    string,
    {
      startedAt: number;
      turn: number | null;
      trigger: 'manual' | 'auto';
      shadowedTokenCount?: number;
      summaryTokens?: number;
    }
  >();

  // info 内容归属于轮次；宿主 send() 经 beginTurn() 开启轮次
  private turnActive = false;
  // info 当前轮次由运行时内容（goal 轮次）开启，而非宿主提示
  private autonomousTurn = false;
  // info 实时助手流尝试身份表（attemptId → 所属 turn/step）
  private readonly liveAttempts = new Map<string, { turn: number; step: number }>();
  // info 已观测到实时流内容的 `${turn}:${step}` 集合（结算消息据此避免重复补齐）
  private readonly liveSteps = new Set<string>();
  // info 实时流路径的合成负序号种子（避免与持久事件 seq 冲突，结算时替换为真实 seq）
  private liveSeqSeed = 0;

  // info 构造函数（注入 sink）
  constructor(private readonly sink: DshStreamSink) {}

  // info 标记下一个轮次为宿主提示轮次；连接层在每次 bridge prompt 前调用
  beginTurn(): void {
    this.startedTools.clear();
    this.turnActive = true;
    this.autonomousTurn = false;
  }

  // info 回滚一个提示从未到达运行时的 beginTurn()
  abortTurn(): void {
    this.turnActive = false;
    this.autonomousTurn = false;
  }

  // info 现在发射某调用的输入部件，如同其 tool/call 事件已经到达。
  // info bridge socket 可能快于 session 事件流，无 tool 部件的 approval chunk 会截断轮次累积器。
  // info 真正的 tool/call 随后在 startedTools 上 no-op
  ensureToolCall(callId: string, toolName: string, input: Record<string, unknown>): void {
    if (this.startedTools.has(callId)) return;
    this.ensureTurnOpen();
    this.handleToolCall({ callId: callId as ToolCallId, name: toolName, arguments: JSON.stringify(input) });
  }

  // info 无宿主开启轮次的内容 = 运行时自行开启（goal 轮次）
  private ensureTurnOpen(): void {
    if (this.turnActive) return;
    this.sink.onAutonomousTurnState('started');
    this.turnActive = true;
    this.autonomousTurn = true;
  }

  // info 处理一个 session 事件
  handleEvent(event: SessionEvent): void {
    switch (event.type) {
      case 'turn/start':
        this.flushPendingProviderUsage();
        this.turnUsage = emptyTurnUsage();
        // info 宿主轮次在 beginTurn 中清除（先于跨 channel 事件竞争）。
        // info 此处保留 bridge 先行的合成调用；普通自主轮次仍为 inactive 并正常清除
        if (!this.turnActive) this.startedTools.clear();
        this.resetStepTiming();
        return;
      case 'step/start':
        this.startProviderAttempt(event.data, true);
        return;
      case 'assistant/message':
        this.ensureTurnOpen();
        this.handleAssistantMessage(event.data, event.seq);
        return;
      case 'tool/call':
        this.ensureTurnOpen();
        this.handleToolCall(event.data);
        return;
      case 'tool/result':
        this.ensureTurnOpen();
        this.handleToolResult(event.data);
        return;
      case 'turn/end': {
        this.flushPendingProviderUsage();
        // info 从未携带内容的轮次（pre-step 即被拒的陈旧 goal 轮次）无需结算 —
        // info 呈现它会捏造一个空的宿主轮次
        if (!this.turnActive) return;
        this.turnActive = false;
        if (this.autonomousTurn) {
          this.autonomousTurn = false;
          // info 所有权释放必须先于终态 turn-complete（宿主契约）
          this.sink.onAutonomousTurnState('finished');
        }
        this.sink.onTurnEnd(event.data.reason);
        return;
      }
      case 'llm/retry':
        this.flushPendingProviderUsage();
        this.handleRetry(event.data);
        return;
      case 'llm/retry-started':
        this.startProviderAttempt(event.data, false);
        return;
      case 'step/end':
        this.flushPendingProviderUsage();
        this.resetStepTiming();
        return;
      case 'compaction/start':
        this.handleCompactionStart(event.data);
        return;
      case 'compaction/summary':
        this.handleCompactionSummary(event.data, event.seq);
        return;
      case 'compaction/end':
        this.handleCompactionEnd(event.data);
        return;
      case 'plan/mode':
        this.sink.onPlanMode(event.data.active);
        return;
      default:
        // info user/message、todo/write、request/*、approval/*、compaction/prune、
        // info session/end-seed 及联合未知的合并扩展类型：未知事件的 MUST-refuse 规则
        // info 适用于日志重建（运行时职责），不在此处
        return;
    }
  }

  // info 生成 block 唯一 id
  private blockId(index: number): string {
    return `dsh-${this.turnSeq}-${index}`;
  }

  // info 处理进程内实时助手流帧（0.3 起模型增量不再写入会话日志）
  handleAssistantStreamFrame(frame: AssistantStreamFrame): void {
    if (frame.type === 'start') {
      this.ensureTurnOpen();
      this.liveAttempts.set(frame.attemptId, { turn: frame.turn, step: frame.step });
      this.liveSteps.add(`${frame.turn}:${frame.step}`);
      return;
    }
    if (frame.type === 'chunk') {
      const attempt = this.liveAttempts.get(frame.attemptId);
      if (!attempt) return;
      this.handleAssistantChunk({ turn: attempt.turn, step: attempt.step, chunk: frame.chunk });
      return;
    }
    const attempt = this.liveAttempts.get(frame.attemptId);
    if (!attempt) return;
    this.liveAttempts.delete(frame.attemptId);
    // info 已放弃的尝试不会有持久结算消息接管该步骤
    if (frame.outcome.kind === 'abandoned') this.liveSteps.delete(`${attempt.turn}:${attempt.step}`);
  }

  // info 处理实时助手增量 chunk
  private handleAssistantChunk(data: { turn: number; step: number; chunk: StreamChunk }): void {
    const stepKey = `${data.turn}:${data.step}`;
    if (stepKey !== this.lastStepKey) {
      // info 兼容无可见 step/start 时产生的日志
      this.startProviderAttempt(data, true);
    }
    const chunk = data.chunk;
    switch (chunk.type) {
      case 'block-start': {
        // info 块开启（text / reasoning）
        if (chunk.blockType === 'text') this.openBlock(chunk.index, 'text');
        else if (chunk.blockType === 'reasoning') this.openBlock(chunk.index, 'reasoning');
        return;
      }
      case 'text-delta': {
        // info 文本增量
        if (!this.openBlocks.has(chunk.index)) this.openBlock(chunk.index, 'text');
        this.firstTokenAt ??= Date.now();
        this.sink.enqueue({ type: 'text-delta', id: this.blockId(chunk.index), delta: chunk.text });
        return;
      }
      case 'reasoning-delta': {
        // info 思考增量
        if (!this.openBlocks.has(chunk.index)) this.openBlock(chunk.index, 'reasoning');
        this.firstTokenAt ??= Date.now();
        this.sink.enqueue({ type: 'reasoning-delta', id: this.blockId(chunk.index), delta: chunk.text });
        return;
      }
      case 'block-end': {
        // info 块结束
        const kind = this.openBlocks.get(chunk.index);
        this.openBlocks.delete(chunk.index);
        if (kind === 'text') this.sink.enqueue({ type: 'text-end', id: this.blockId(chunk.index) });
        else if (kind === 'reasoning') {
          const openedAt = this.reasoningOpenedAt.get(chunk.index);
          this.reasoningOpenedAt.delete(chunk.index);
          if (openedAt !== undefined) this.thinkingMs += Date.now() - openedAt;
          this.sink.enqueue({ type: 'reasoning-end', id: this.blockId(chunk.index) });
        }
        return;
      }
      case 'usage':
        // info 终态 usage（合成负序号，待 assistant/message 以真实 seq 记账）
        this.captureProviderUsage(data, -(++this.liveSeqSeed), chunk.usage);
        return;
      default:
        // info tool-call-delta / finish 经由持久的 tool 与 message 事件呈现
        return;
    }
  }

  // info 开启一次 provider 尝试（newStep=true 时视为新 step）
  private startProviderAttempt(data: { turn: number; step: number }, newStep: boolean): void {
    if (newStep) {
      this.flushPendingProviderUsage();
      const stepKey = `${data.turn}:${data.step}`;
      if (stepKey !== this.lastStepKey) {
        this.lastStepKey = stepKey;
        this.turnSeq += 1;
        this.openBlocks.clear();
      }
    }
    this.resetStepTiming();
    this.stepStartedAt = Date.now();
  }

  // info 打开一个流块并发射对应 start chunk
  private openBlock(index: number, kind: 'text' | 'reasoning'): void {
    this.openBlocks.set(index, kind);
    if (kind === 'reasoning') this.reasoningOpenedAt.set(index, Date.now());
    this.sink.enqueue({ type: kind === 'text' ? 'text-start' : 'reasoning-start', id: this.blockId(index) });
  }

  // info 重置 step 计时状态
  private resetStepTiming(): void {
    this.stepStartedAt = undefined;
    this.firstTokenAt = undefined;
    this.thinkingMs = 0;
    this.reasoningOpenedAt.clear();
  }

  // info 取出该 assistant/message 关闭的 step 的 provider 调用指标；无 chunk 流式时返回 undefined
  private takeStepMetrics(): DshInvocationMetrics | undefined {
    const startedAt = this.stepStartedAt;
    if (startedAt === undefined) return undefined;
    const now = Date.now();
    // info 累计打开中 reasoning 块的思考时长
    const openThinkingMs = [...this.reasoningOpenedAt.values()].reduce((total, openedAt) => total + now - openedAt, 0);
    const thinkingMs = this.thinkingMs + openThinkingMs;
    const metrics: DshInvocationMetrics = {
      ...(this.firstTokenAt !== undefined ? { timeFirstTokenMs: this.firstTokenAt - startedAt } : {}),
      timeCompletionMs: now - startedAt,
      ...(thinkingMs > 0 ? { timeThinkingMs: thinkingMs } : {}),
    };
    this.resetStepTiming();
    return metrics;
  }

  // info 处理 tool/call 事件
  private handleToolCall(data: Pick<SessionEventMap['tool/call'], 'callId' | 'name' | 'arguments'>): void {
    const toolCallId = data.callId;
    const toolName = data.name;
    if (!toolCallId || this.startedTools.has(toolCallId)) return;
    this.startedTools.set(toolCallId, toolName);
    this.sink.enqueue({
      type: 'tool-input-start',
      toolCallId,
      toolName,
      dynamic: true,
      providerExecuted: true,
      providerMetadata: toolProviderMetadata(toolName),
    } as unknown as UIMessageChunk);
    this.sink.enqueue({
      type: 'tool-input-available',
      toolCallId,
      toolName,
      input: parseToolArguments(data.arguments),
      dynamic: true,
      providerExecuted: true,
      providerMetadata: toolProviderMetadata(toolName),
    } as unknown as UIMessageChunk);
  }

  // info 处理 tool/result 事件（0.3 起工具消息直接携带调用身份与错误标记）
  private handleToolResult(data: SessionEventMap['tool/result']): void {
    const { message } = data;
    const toolCallId = message.toolCallId;
    if (!toolCallId) return;
    // info 无前置 tool/call 的结果（防御）仍需其输入部件
    if (!this.startedTools.has(toolCallId)) {
      this.handleToolCall({ callId: toolCallId, name: 'unknown', arguments: '{}' });
    }
    const toolName = this.startedTools.get(toolCallId) ?? 'unknown';
    const output = message.content;
    if (data.error !== undefined || message.isError === true) {
      this.sink.enqueue({
        type: 'tool-output-error',
        toolCallId,
        errorText: stringifyToolOutput(output),
        dynamic: true,
        providerExecuted: true,
        providerMetadata: toolProviderMetadata(toolName, data.error ? { error: data.error } : {}),
      } as unknown as UIMessageChunk);
      return;
    }
    this.sink.enqueue({
      type: 'tool-output-available',
      toolCallId,
      output: normalizeToolOutput(output),
      dynamic: true,
      providerExecuted: true,
      providerMetadata: toolProviderMetadata(toolName),
    } as unknown as UIMessageChunk);
  }

  // info 处理 assistant/message 事件
  private handleAssistantMessage(data: SessionEventMap['assistant/message'], seq: number): void {
    const stepKey = `${data.turn}:${data.step}`;
    if (!this.liveSteps.delete(stepKey)) {
      // info 未观测到实时流（如重放/恢复）时从持久消息内容补齐可见块
      this.emitFallbackAssistantContent(data);
    }
    const messageUsage = data.usage;
    if (messageUsage) {
      // info dsh token 计数不相交：计费输入 = input + cacheRead + cacheWrite
      const promptTokens =
        messageUsage.inputTokens + (messageUsage.cacheReadTokens ?? 0) + (messageUsage.cacheWriteTokens ?? 0);
      const completionTokens = messageUsage.outputTokens;
      this.turnUsage.promptTokens += promptTokens;
      this.turnUsage.completionTokens += completionTokens;
      this.turnUsage.totalTokens += promptTokens + completionTokens;
      if (messageUsage.reasoningTokens !== undefined) {
        this.turnUsage.thoughtsTokens += messageUsage.reasoningTokens;
        this.turnUsage.hasReasoning = true;
      }
      this.sink.enqueue({
        type: 'message-metadata',
        messageMetadata: {
          totalTokens: this.turnUsage.totalTokens,
          stats: {
            inputTokens: this.turnUsage.promptTokens,
            outputTokens: this.turnUsage.completionTokens,
            totalTokens: this.turnUsage.totalTokens,
            ...(this.turnUsage.hasReasoning
              ? { outputTokenDetails: { reasoningTokens: this.turnUsage.thoughtsTokens } }
              : {}),
          },
        },
      } as UIMessageChunk);
    }

    const pending = this.takePendingProviderUsage(data.turn, data.step);
    const usage = pending?.usage ?? messageUsage;
    if (!usage) return;
    const metrics = pending?.metrics ?? this.takeStepMetrics();
    this.sink.onAssistantUsage({
      turn: data.turn,
      seq: pending !== undefined && pending.seq >= 0 ? pending.seq : seq,
      usage,
      model: data.message.source.model,
      ...(metrics ? { metrics } : {}),
    });
  }

  // info 从持久 assistant/message 补齐未实时观测到的文本与思考块
  private emitFallbackAssistantContent(data: SessionEventMap['assistant/message']): void {
    this.startProviderAttempt({ turn: data.turn, step: data.step }, true);
    const content = data.message.content;
    for (let index = 0; index < content.length; index += 1) {
      const block = content[index];
      if (block.type !== 'text' && block.type !== 'reasoning') continue;
      if (!block.text) continue;
      const kind = block.type === 'text' ? 'text' : 'reasoning';
      this.openBlock(index, kind);
      this.sink.enqueue({
        type: kind === 'text' ? 'text-delta' : 'reasoning-delta',
        id: this.blockId(index),
        delta: block.text,
      });
      this.openBlocks.delete(index);
      if (kind === 'reasoning') this.reasoningOpenedAt.delete(index);
      this.sink.enqueue({ type: kind === 'text' ? 'text-end' : 'reasoning-end', id: this.blockId(index) });
    }
  }

  // info 捕获终态 usage 为 pending（等待 assistant/message 或边界 flush）
  private captureProviderUsage(data: { turn: number; step: number }, seq: number, usage: TokenUsage): void {
    this.flushPendingProviderUsage();
    const metrics = this.takeStepMetrics();
    this.pendingProviderUsage = {
      turn: data.turn,
      step: data.step,
      seq,
      usage,
      ...(metrics ? { metrics } : {}),
    };
  }

  // info 取出匹配 (turn, step) 的 pending usage
  private takePendingProviderUsage(turn: number, step: number) {
    const pending = this.pendingProviderUsage;
    if (!pending || pending.turn !== turn || pending.step !== step) return undefined;
    this.pendingProviderUsage = undefined;
    return pending;
  }

  // info flush 挂起的 provider usage
  private flushPendingProviderUsage(): void {
    const pending = this.pendingProviderUsage;
    if (!pending) return;
    this.pendingProviderUsage = undefined;
    this.sink.onAssistantUsage(pending);
  }

  // info 处理 llm/retry（maxRetries 仅在 retry 插件 always 模式缺失，本 composition 不选该模式）
  private handleRetry(data: SessionEventMap['llm/retry']): void {
    this.sink.onApiRetry({
      attempt: data.retry,
      maxRetries: data.mode === 'normal' ? data.maxRetries : 0,
      retryDelayMs: data.delayMs,
      errorStatus: data.failure.status ?? null,
      errorCategory: data.failure.code,
    });
  }

  // info 处理 compaction/start
  private handleCompactionStart(data: SessionEventMap['compaction/start']): void {
    // info 有 sourceCommandId 表示手动触发
    const trigger = data.sourceCommandId !== undefined ? 'manual' : 'auto';
    this.activeCompactions.set(data.compactionId, {
      startedAt: Date.now(),
      turn: data.turn,
      trigger,
    });
    this.sink.onCompaction({ type: 'compaction-start', data: { trigger } });
  }

  // info 处理 compaction/summary
  private handleCompactionSummary(data: SessionEventMap['compaction/summary'], seq: number): void {
    const state = this.activeCompactions.get(data.compactionId);
    if (!state) return;
    state.shadowedTokenCount = data.shadowedTokenCount;
    if (!data.usage) return;
    state.summaryTokens = data.usage.outputTokens;
    // info summarize 调用是真实 provider 支出但从不产生 assistant/message，
    // info 因此在此记录调用；它不计入轮次的 message-metadata
    this.sink.onAssistantUsage({
      turn: state.turn ?? 0,
      seq,
      usage: data.usage,
      model: data.model,
    });
  }

  // info 处理 compaction/end
  private handleCompactionEnd(data: SessionEventMap['compaction/end']): void {
    const state = this.activeCompactions.get(data.compactionId);
    this.activeCompactions.delete(data.compactionId);
    const error = data.error || undefined;
    if (error !== undefined) {
      this.sink.onCompaction({ type: 'compaction-error', data: { error } });
      return;
    }
    const completedAt = Date.now();
    // info 区域范围指标（被遮蔽 token vs 摘要大小）；锚点 UI 只渲染差值，
    // info 正是此折叠节省的部分
    const anchor: CompactionAnchorData & { startedAt?: string; phase?: string } = {
      trigger: state?.trigger ?? 'auto',
      completedAt: new Date(completedAt).toISOString(),
      ...(state
        ? {
            startedAt: new Date(state.startedAt).toISOString(),
            durationMs: completedAt - state.startedAt,
          }
        : {}),
      ...(state?.shadowedTokenCount !== undefined && state.summaryTokens !== undefined
        ? { preTokens: state.shadowedTokenCount, postTokens: state.summaryTokens }
        : {}),
    };
    this.sink.onCompaction({ type: 'compaction-complete', data: anchor });
  }
}

// info 轮次 token 累计结构
interface TurnUsageTotals {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  thoughtsTokens: number;
  hasReasoning: boolean;
}

// info 空轮次累计
function emptyTurnUsage(): TurnUsageTotals {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0, thoughtsTokens: 0, hasReasoning: false };
}

// info 判断是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info dsh 将工具参数保持为模型产出的原始 JSON 字符串；任何解析失败返回 {}
function parseToolArguments(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// info dsh 将每个工具结果包裹在 MCP content 块中，全文本结果将载荷藏于 JSON 字符串内。
// info 与 Claude Code 适配器相同方式解包，让下游消费者（工具卡片、引用解析、持久化投影）
// info 跨运行时看到同一形态
function normalizeToolOutput(output: readonly ContentBlock[]): unknown {
  const texts = output.filter((entry): entry is Extract<ContentBlock, { type: 'text' }> => entry.type === 'text');
  if (texts.length === 0 || texts.length !== output.length) return output;

  const text = texts.map((entry) => entry.text).join('\n');
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

// info 将工具输出字符串化（错误文本用）
function stringifyToolOutput(output: readonly ContentBlock[]): string {
  const text = output
    .filter((entry): entry is Extract<ContentBlock, { type: 'text' }> => entry.type === 'text')
    .map((entry) => entry.text)
    .join('\n');
  if (text) return text;
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
}
