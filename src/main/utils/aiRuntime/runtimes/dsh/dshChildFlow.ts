// info DSH 子代理协调器 — 单个 dsh 运行时连接的后代会话管理
// info 职责：准入后代会话、将子会话绑定到生成它的根工具调用、
// info 将子会话事件投影为带父级标记的 chunk、维护后台任务面板状态
// info 准入信号有两个且缺一不可：SDK 线路的 subagent.started 仅在 session/created 时触发
// info （冷恢复时不触发），而 bridge 的 subagent/lifecycle 每驻留周期触发但走不同管道，
// info 可能晚于子事件到达，因此未绑定的子事件会先缓冲（有上限）等待绑定
// info 绑定规则：连接上报的每个可生成工具调用作为锚点
// info subagent/subagent_fork 锚点无目标，子会话首个周期绑定到最老锚点
// info send_message 锚点携带目标会话 ID，仅对未绑定目标排队（冷恢复），按精确匹配绑定
// info 调用失败（未产生周期）会撤回排队锚点；后续周期复用连接持久绑定
// info 后代（孙子级）扁平化合并到其祖先的流中

import type { AssistantStreamFrame } from '@deepseek-ai/dsh-agent';
import type { BridgeNotificationMap } from '@yuan-platform/dsh-bridge';
import type { ContentBlock, StreamChunk, TokenUsage } from '@deepseek-ai/dsh-llm';
import type { SessionEvent, SessionEventMap } from '@deepseek-ai/dsh-session';
import type { UIMessageChunk } from 'ai';

import { aiLogger } from '../../../logger';
import type { AgentSessionBackgroundTasks } from '../../../../../shared/ai/agentSessionBackgroundTasks';

import { DSH_TRANSPORT } from './dshStreamAdapter';

// info 日志实例
const logger = aiLogger;

// info 可锚定子对话的工具名集合（生成或唤醒子会话）
const CHILD_ANCHOR_TOOLS = new Set(['subagent', 'subagent_fork', 'send_message']);

// info 绑定未完成时每个子会话的缓冲事件上限
const MAX_UNBOUND_EVENTS = 1_000;

// info 子代理生命周期边缘类型
type SubagentLifecycleEdge = BridgeNotificationMap['subagent/lifecycle'];

// info 任务生命周期边缘（dsh 层中立的形状，由连接层翻译为渲染层事件）
export interface DshTaskEdge {
  // info 任务标识（子会话 ID）
  taskId: string;
  // info 关联的根工具调用 ID
  toolUseId?: string;
  // info 任务状态
  status: 'in_progress' | 'completed' | 'stopped' | 'error';
  // info 任务标题（来自 spawn 的 description）
  title?: string;
  // info 错误信息（status=error 时）
  error?: string;
}

// info 子代理接收端接口（由连接层实现）
export interface DshSubagentSink {
  // info 当前父轮次的活跃标识，轮次间为 null
  // info 子项打开时捕获，并在该项每个 chunk 上回传，
  // info 保证一项绝不跨两个宿主流（否则持久化累加器会静默终止导致整轮空持久化）
  currentTurnToken(): number | null;
  // info 在项打开时固定的轮次标识下路由一个带父级标记的 chunk
  emitFlowChunk(rootToolCallId: string, chunk: UIMessageChunk, turnToken: number | null): void;
  // info 任务生命周期边缘（宿主保留每个任务的最新状态）
  emitTaskEvent(edge: DshTaskEdge, edgeId: string): void;
  // info 发布具有活跃驻留周期的子任务完整集合（REPLACE 语义）
  emitTasks(tasks: AgentSessionBackgroundTasks): void;
  // info 发布后台工作状态（是否有活跃子任务）
  emitWorkState(active: boolean): void;
  // info 记录子会话的 token 用量
  recordChildUsage(info: {
    childSessionId: string;
    turn: number;
    seq: number;
    usage: TokenUsage;
    model?: string;
  }): void;
}

// info 子会话状态
interface ChildState {
  // info 父会话 ID
  parentSessionId: string;
  // info 该子会话流渲染所挂的根工具调用，绑定前为 undefined
  rootCallId?: string;
  // info spawn 的 description（任务标题），由绑定锚点携带
  title?: string;
  // info 当前活跃驻留周期（每个子会话一次一个 Activation）
  activeRunId?: string;
  // info 子事件投影器（绑定后创建）
  projection?: DshChildProjection;
  // info 绑定前缓冲的事件或实时帧（保持到达顺序）
  buffered: ChildBufferedItem[];
  // info 缓冲是否已溢出
  bufferOverflow: boolean;
}

// info 子会话绑定前的缓冲项（持久事件与实时助手流帧共用顺序队列）
type ChildBufferedItem =
  | { kind: 'event'; event: SessionEvent }
  | { kind: 'frame'; frame: AssistantStreamFrame };

// info 子代理协调器类
export class DshSubagentCoordinator {
  // info 子会话状态表（子会话 ID → 状态）
  private readonly children = new Map<string, ChildState>();
  // info 等待子周期的生成/唤醒工具调用锚点，send_message 锚点携带目标会话
  private readonly pendingAnchors: Array<{ callId: string; title?: string; target?: string }> = [];
  // info 后台工作状态
  private workStateActive = false;

  // info 构造函数
  constructor(
    private readonly mainSessionId: string,
    private readonly sink: DshSubagentSink,
  ) {}

  // info 观察一个主流 chunk：可生成子会话的工具调用成为绑定锚点
  noteMainChunk(chunk: UIMessageChunk): void {
    if (chunk.type === 'tool-output-error') {
      // info 失败的调用不会产生子周期，撤回其未消费锚点，
      // info 防止后续对同一目标的重试绑定到已死的工具卡片
      const stale = this.pendingAnchors.findIndex((anchor) => anchor.callId === chunk.toolCallId);
      if (stale !== -1) this.pendingAnchors.splice(stale, 1);
      return;
    }
    if (chunk.type !== 'tool-input-available' || !CHILD_ANCHOR_TOOLS.has(chunk.toolName)) return;
    const input = chunk.input as { description?: unknown; subagent_id?: unknown } | null | undefined;
    if (chunk.toolName === 'send_message') {
      // info 仅对未绑定目标排队：热唤醒会复用持久绑定，
      // info 其锚点若排队将永远不被消费
      const target = typeof input?.subagent_id === 'string' ? input.subagent_id : undefined;
      if (!target || this.children.get(target)?.rootCallId !== undefined) return;
      this.pendingAnchors.push({ callId: chunk.toolCallId, target });
      return;
    }
    const description = input?.description;
    this.pendingAnchors.push({
      callId: chunk.toolCallId,
      ...(typeof description === 'string' && description ? { title: description } : {}),
    });
  }

  // info SDK 线路的 subagent.started — 与 session.event 同管道，先于子事件到达
  handleSdkSubagentStarted(parentSessionId: string, childSessionId: string): void {
    this.bindChild(childSessionId, parentSessionId);
  }

  // info bridge 的 subagent/lifecycle — 每周期的权威边缘（含冷恢复）
  handleLifecycle(edge: SubagentLifecycleEdge): void {
    const child = this.bindChild(edge.childSessionId, edge.parentSessionId);
    if (edge.phase === 'start') {
      child.activeRunId = edge.runId;
      this.publishTaskEdge(edge.childSessionId, child, 'started', edge.runId);
    } else {
      if (child.activeRunId === edge.runId || child.activeRunId === undefined) child.activeRunId = undefined;
      this.publishTaskEdge(edge.childSessionId, child, 'ended', edge.runId, edge.stopReason);
    }
    this.publishTasks();
  }

  // info 判断该会话 ID 是否属于（或可能竞态属于）后代会话
  ownsSession(sessionId: string): boolean {
    return sessionId !== this.mainSessionId;
  }

  // info 路由一个后代 session.event，未知/未绑定的子会话先缓冲直到绑定
  handleChildEvent(sessionId: string, event: SessionEvent): void {
    this.enqueueChildItem(sessionId, { kind: 'event', event });
  }

  // info 路由一个后代实时助手流帧，未知/未绑定的子会话先缓冲直到绑定
  handleChildAssistantFrame(sessionId: string, frame: AssistantStreamFrame): void {
    this.enqueueChildItem(sessionId, { kind: 'frame', frame });
  }

  // info 将子会话项投递给已绑定的投影器，否则入缓冲
  private enqueueChildItem(sessionId: string, item: ChildBufferedItem): void {
    const child = this.children.get(sessionId) ?? this.admit(sessionId, undefined);
    const projection = child.projection;
    if (projection) {
      this.applyChildItem(projection, item);
      return;
    }
    if (child.buffered.length >= MAX_UNBOUND_EVENTS) {
      if (!child.bufferOverflow) {
        child.bufferOverflow = true;
        logger.warn('[DshSubagentCoordinator] 子会话未绑定缓冲溢出，丢弃最旧事件', { sessionId });
      }
      child.buffered.shift();
    }
    child.buffered.push(item);
  }

  // info 将单条缓冲项应用到子会话投影器
  private applyChildItem(projection: DshChildProjection, item: ChildBufferedItem): void {
    if (item.kind === 'event') projection.handleEvent(item.event);
    else projection.handleAssistantFrame(item.frame);
  }

  // info 关闭并释放全部子会话状态
  close(): void {
    for (const child of this.children.values()) child.buffered.length = 0;
    this.children.clear();
    this.pendingAnchors.length = 0;
    if (this.workStateActive) {
      this.workStateActive = false;
      this.sink.emitWorkState(false);
    }
  }

  // info 准入一个子会话（不存在则创建空状态）
  private admit(childSessionId: string, parentSessionId: string | undefined): ChildState {
    const existing = this.children.get(childSessionId);
    if (existing) return existing;
    const child: ChildState = {
      parentSessionId: parentSessionId ?? '',
      buffered: [],
      bufferOverflow: false,
    };
    this.children.set(childSessionId, child);
    return child;
  }

  // info 绑定子会话（记录父会话并尝试解析根锚点）
  private bindChild(childSessionId: string, parentSessionId: string): ChildState {
    const child = this.admit(childSessionId, parentSessionId);
    if (!child.parentSessionId) child.parentSessionId = parentSessionId;
    if (child.rootCallId === undefined) this.resolveRoot(childSessionId, child);
    return child;
  }

  // info 绑定到连接持久的根：直接子会话取锚点，更深层取祖先的根
  private resolveRoot(childSessionId: string, child: ChildState): void {
    if (!child.parentSessionId) return;
    if (child.parentSessionId === this.mainSessionId) {
      const targeted = this.pendingAnchors.findIndex((anchor) => anchor.target === childSessionId);
      const index = targeted !== -1 ? targeted : this.pendingAnchors.findIndex((anchor) => anchor.target === undefined);
      if (index === -1) return;
      const [anchor] = this.pendingAnchors.splice(index, 1);
      child.rootCallId = anchor.callId;
      if (anchor.title !== undefined) child.title = anchor.title;
    } else {
      const parent = this.children.get(child.parentSessionId);
      if (parent?.rootCallId === undefined) return;
      child.rootCallId = parent.rootCallId;
      child.title = parent.title;
    }
    this.activateProjection(childSessionId, child);
    // info 新绑定的祖先可能解锁缓冲中的孙子会话
    for (const [id, pending] of this.children) {
      if (pending.rootCallId === undefined && pending.parentSessionId === childSessionId) {
        this.resolveRoot(id, pending);
      }
    }
  }

  // info 激活子事件投影器并回放缓冲事件
  private activateProjection(childSessionId: string, child: ChildState): void {
    if (child.projection || child.rootCallId === undefined) return;
    const projection = new DshChildProjection(childSessionId, child.rootCallId, this.sink);
    child.projection = projection;
    const backlog = child.buffered;
    child.buffered = [];
    for (const item of backlog) this.applyChildItem(projection, item);
  }

  // info 发布任务生命周期边缘（仅直接子会话产生任务行，更深层并入祖先流）
  private publishTaskEdge(
    childSessionId: string,
    child: ChildState,
    phase: 'started' | 'ended',
    runId: string,
    stopReason?: string,
  ): void {
    if (child.parentSessionId !== this.mainSessionId) return;
    const status =
      phase === 'started'
        ? 'in_progress'
        : stopReason === 'completed'
          ? 'completed'
          : stopReason === 'aborted'
            ? 'stopped'
            : 'error';
    const edge: DshTaskEdge = {
      taskId: childSessionId,
      ...(child.rootCallId !== undefined ? { toolUseId: child.rootCallId } : {}),
      status,
      ...(child.title !== undefined ? { title: child.title } : {}),
      ...(status === 'error' && stopReason !== undefined ? { error: `subagent run ended: ${stopReason}` } : {}),
    };
    this.sink.emitTaskEvent(edge, `${runId}-${phase}`);
  }

  // info 发布活跃子任务完整集合（REPLACE 语义）
  private publishTasks(): void {
    const tasks: AgentSessionBackgroundTasks = [];
    let activeEpochs = 0;
    for (const [sessionId, child] of this.children) {
      if (child.activeRunId === undefined) continue;
      activeEpochs += 1;
      if (child.parentSessionId !== this.mainSessionId) continue;
      tasks.push({
        id: sessionId,
        type: 'subagent',
        description: child.title ?? sessionId,
        ...(child.rootCallId !== undefined ? { toolCallId: child.rootCallId } : {}),
      });
    }
    this.sink.emitTasks(tasks);
    const active = activeEpochs > 0;
    if (active !== this.workStateActive) {
      this.workStateActive = active;
      this.sink.emitWorkState(active);
    }
  }
}

// info 子会话精简投影器
// info 内容与工具事件转为带父级标记的 chunk，轮次/步骤/压缩生命周期保留在子会话内部
// info 沿用主流适配器的块 ID 纪律，使用子会话范围前缀保证 ID 不与主流（或其他子会话）冲突
class DshChildProjection {
  // info 轮次序号（用于块 ID 前缀）
  private turnSeq = 0;
  // info 上一个步骤键（turn:step）
  private lastStepKey?: string;
  // info 打开的内容块（块索引 → 类型）
  private readonly openBlocks = new Map<number, 'text' | 'reasoning'>();
  // info 已开始的工具调用（callId → 工具名）
  private readonly startedTools = new Map<string, string>();
  // info 内容块打开时固定的目的地轮次标识（块 ID → token）
  private readonly blockTurnTokens = new Map<string, number | null>();
  // info 工具调用输入发出时固定的目的地轮次标识（callId → token）
  private readonly toolTurnTokens = new Map<string, number | null>();
  // info 块 ID 前缀（子会话隔离）
  private readonly idPrefix: string;
  // info 实时助手流尝试身份表（attemptId → 所属 turn/step）
  private readonly liveAttempts = new Map<string, { turn: number; step: number }>();
  // info 已观测到实时流内容的 `${turn}:${step}` 集合
  private readonly liveSteps = new Set<string>();

  // info 构造函数
  constructor(
    private readonly childSessionId: string,
    private readonly rootCallId: string,
    private readonly sink: DshSubagentSink,
  ) {
    this.idPrefix = `dsh-c${childSessionId.slice(0, 8)}`;
  }

  // info 事件路由入口
  handleEvent(event: SessionEvent): void {
    switch (event.type) {
      case 'tool/call':
        this.handleToolCall(event.data);
        return;
      case 'tool/result':
        this.handleToolResult(event.data);
        return;
      case 'assistant/message': {
        if (!this.liveSteps.delete(`${event.data.turn}:${event.data.step}`)) {
          this.emitFallbackAssistantContent(event.data);
        }
        const usage = event.data.usage;
        if (usage) {
          this.sink.recordChildUsage({
            childSessionId: this.childSessionId,
            turn: event.data.turn,
            seq: event.seq,
            usage,
            model: event.data.message.source.model,
          });
        }
        return;
      }
      default:
        // info 轮次/步骤生命周期、压缩、todo 等保留在子会话内部
        // info 面向父级的结果通过 subagent 工具结果/通知到达
        return;
    }
  }

  // info 实时助手流帧路由入口
  handleAssistantFrame(frame: AssistantStreamFrame): void {
    if (frame.type === 'start') {
      this.ensureStep(frame.turn, frame.step);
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
    if (frame.outcome.kind === 'abandoned') this.liveSteps.delete(`${attempt.turn}:${attempt.step}`);
  }

  // info 进入新的 (turn, step) 时递增块序号命名空间并清空打开块
  private ensureStep(turn: number, step: number): void {
    const stepKey = `${turn}:${step}`;
    if (stepKey === this.lastStepKey) return;
    this.lastStepKey = stepKey;
    this.turnSeq += 1;
    this.openBlocks.clear();
  }

  // info 从持久 assistant/message 补齐未实时观测到的文本与思考块
  private emitFallbackAssistantContent(data: SessionEventMap['assistant/message']): void {
    this.ensureStep(data.turn, data.step);
    const content = data.message.content;
    for (let index = 0; index < content.length; index += 1) {
      const block = content[index];
      if (block.type !== 'text' && block.type !== 'reasoning') continue;
      if (!block.text) continue;
      const kind = block.type === 'text' ? 'text' : 'reasoning';
      this.openBlock(index, kind);
      const token = this.blockToken(index);
      this.emit(
        {
          type: kind === 'text' ? 'text-delta' : 'reasoning-delta',
          id: this.blockId(index),
          delta: block.text,
        },
        token,
      );
      this.openBlocks.delete(index);
      this.blockTurnTokens.delete(this.blockId(index));
      this.emit({ type: kind === 'text' ? 'text-end' : 'reasoning-end', id: this.blockId(index) }, token);
    }
  }

  // info 发出一个带父级标记的 chunk
  private emit(chunk: UIMessageChunk, turnToken: number | null): void {
    this.sink.emitFlowChunk(this.rootCallId, chunk, turnToken);
  }

  // info 生成块 ID
  private blockId(index: number): string {
    return `${this.idPrefix}-${this.turnSeq}-${index}`;
  }

  // info 内容块的 providerMetadata
  private contentMetadata() {
    return {
      'dsh-agent': { transport: DSH_TRANSPORT, parentToolCallId: this.rootCallId, childSessionId: this.childSessionId },
    };
  }

  // info 工具块的 providerMetadata
  private toolMetadata(toolName: string, extra: Record<string, unknown> = {}) {
    return {
      'dsh-agent': {
        transport: DSH_TRANSPORT,
        parentToolCallId: this.rootCallId,
        tool: { type: 'builtin', name: toolName },
        childSessionId: this.childSessionId,
        toolName,
        ...extra,
      },
    };
  }

  // info 处理助手增量 chunk（块生命周期）
  private handleAssistantChunk(data: { turn: number; step: number; chunk: StreamChunk }): void {
    this.ensureStep(data.turn, data.step);
    const chunk = data.chunk;
    switch (chunk.type) {
      case 'block-start':
        if (chunk.blockType === 'text' || chunk.blockType === 'reasoning') {
          this.openBlock(chunk.index, chunk.blockType);
        }
        return;
      case 'text-delta':
        if (!this.openBlocks.has(chunk.index)) this.openBlock(chunk.index, 'text');
        this.emit(
          { type: 'text-delta', id: this.blockId(chunk.index), delta: chunk.text },
          this.blockToken(chunk.index),
        );
        return;
      case 'reasoning-delta':
        if (!this.openBlocks.has(chunk.index)) this.openBlock(chunk.index, 'reasoning');
        this.emit(
          { type: 'reasoning-delta', id: this.blockId(chunk.index), delta: chunk.text },
          this.blockToken(chunk.index),
        );
        return;
      case 'block-end': {
        const kind = this.openBlocks.get(chunk.index);
        this.openBlocks.delete(chunk.index);
        const token = this.blockToken(chunk.index);
        this.blockTurnTokens.delete(this.blockId(chunk.index));
        if (kind === 'text') this.emit({ type: 'text-end', id: this.blockId(chunk.index) }, token);
        else if (kind === 'reasoning') this.emit({ type: 'reasoning-end', id: this.blockId(chunk.index) }, token);
        return;
      }
      default:
        return;
    }
  }

  // info 读取块的目的地轮次标识
  private blockToken(index: number): number | null {
    return this.blockTurnTokens.get(this.blockId(index)) ?? null;
  }

  // info 打开一个内容块并固定其目的地
  private openBlock(index: number, kind: 'text' | 'reasoning'): void {
    this.openBlocks.set(index, kind);
    const token = this.sink.currentTurnToken();
    this.blockTurnTokens.set(this.blockId(index), token);
    this.emit(
      {
        type: kind === 'text' ? 'text-start' : 'reasoning-start',
        id: this.blockId(index),
        providerMetadata: this.contentMetadata(),
      },
      token,
    );
  }

  // info 处理工具调用（发出 input-start + input-available）
  private handleToolCall(data: Pick<SessionEventMap['tool/call'], 'callId' | 'name' | 'arguments'>): void {
    const toolCallId = data.callId;
    if (!toolCallId || this.startedTools.has(toolCallId)) return;
    this.startedTools.set(toolCallId, data.name);
    const token = this.sink.currentTurnToken();
    this.toolTurnTokens.set(toolCallId, token);
    this.emit(
      {
        type: 'tool-input-start',
        toolCallId,
        toolName: data.name,
        providerExecuted: true,
        dynamic: true,
        providerMetadata: this.toolMetadata(data.name),
      },
      token,
    );
    this.emit(
      {
        type: 'tool-input-available',
        toolCallId,
        toolName: data.name,
        input: parseChildToolArguments(data.arguments),
        providerExecuted: true,
        dynamic: true,
        providerMetadata: this.toolMetadata(data.name),
      },
      token,
    );
  }

  // info 处理工具结果（结果跟随其输入固定的目的地流）
  private handleToolResult(data: SessionEventMap['tool/result']): void {
    const { message } = data;
    const toolCallId = message.toolCallId;
    if (!toolCallId) return;
    if (!this.startedTools.has(toolCallId)) {
      this.handleToolCall({ callId: toolCallId, name: 'unknown', arguments: '{}' });
    }
    const toolName = this.startedTools.get(toolCallId) ?? 'unknown';
    // info 结果必须跟随其输入固定的目的地 — 落到从未见过输入的流会静默杀死该流的累加器
    const token = this.toolTurnTokens.get(toolCallId) ?? null;
    this.toolTurnTokens.delete(toolCallId);
    if (data.error !== undefined || message.isError === true) {
      this.emit(
        {
          type: 'tool-output-error',
          toolCallId,
          errorText: stringifyChildToolOutput(message.content),
          dynamic: true,
          providerExecuted: true,
          providerMetadata: this.toolMetadata(toolName, data.error ? { error: data.error } : {}),
        },
        token,
      );
      return;
    }
    this.emit(
      {
        type: 'tool-output-available',
        toolCallId,
        output: message.content,
        dynamic: true,
        providerExecuted: true,
        providerMetadata: this.toolMetadata(toolName),
      },
      token,
    );
  }
}

// info 解析子工具调用参数 JSON（失败返回空对象）
function parseChildToolArguments(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

// info 子工具输出序列化为文本（优先取 text 条目，否则 JSON 序列化）
function stringifyChildToolOutput(output: readonly ContentBlock[]): string {
  const text = output
    .filter((entry): entry is Extract<(typeof output)[number], { type: 'text' }> => entry.type === 'text')
    .map((entry) => entry.text)
    .join('\n');
  if (text) return text;
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
}
