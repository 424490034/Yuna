import type { PersistenceBackend } from './PersistenceBackend';
import type { StreamListener, ListenerKind, StreamChunkPayload, StreamDonePayload, StreamErrorPayload } from '../stream/types';
import type { TokenUsage } from '../../../aiHelper/ai/feature/types';
import type { PersistentMessagePart } from './types';
import { statsFromTerminal } from './persistenceUtils';
import { aiLogger } from '../../../logger';

// info M8: 语义计时信息（首 token、完成、持续时长）
export interface PersistenceTimings {
  // info placeholder 创建时间戳
  startedAt: number;
  // info 首个 text-delta 到达时间戳
  firstTokenAt?: number;
  // info 流结束时间戳
  completedAt?: number;
  // info 收到的 chunk 总数
  chunkCount: number;
}

// info M8: 持久化失败时的兜底回调签名
// info 当 backend.updateMessage 抛错时调用，由上层决定如何降级（如内存缓存、IPC 通知）
export type PersistFailureHandler = (event: {
  messageId: string;
  phase: 'update' | 'checkpoint';
  error: unknown;
  accumulatedContent: string;
}) => void;

// info PersistenceListener：将 F15 StreamListener 事件转换为持久化操作
// info 注册为 StreamManager 的 StreamListener，在流事件触发时更新消息状态
export class PersistenceListener implements StreamListener {
  // info 唯一标识
  readonly id: string;

  // info TD2: Listener 类型 — 显式契约，替代 ID 前缀匹配
  // info broadcastTopicError 据此跳过 persistence listener，避免循环触发持久化失败回调
  readonly kind: ListenerKind = 'persistence';

  // info 持久化后端
  private backend: PersistenceBackend;

  // info 当前消息 ID
  private messageId: string | null = null;

  // info 累积的文本内容
  private accumulatedContent = '';

  // info 累积的推理/思考内容（think chunk → reasoning part）
  private accumulatedReasoning = '';

  // info 结构化 parts 累积器（tool-call/tool-result/error 按到达顺序存储）
  private structuredParts: PersistentMessagePart[] = [];

  // info A8: 累积的 Token 用量（从 token-usage chunk 捕获）
  // info 流过程中可能收到多次 token-usage chunk（多步累加），保留最新值
  private accumulatedTokenUsage: TokenUsage | null = null;

  // info 是否存活
  private alive = true;

  // info M8: 语义计时
  private timings: PersistenceTimings = {
    startedAt: 0,
    chunkCount: 0,
  };

  // info M8: 周期性 checkpoint 定时器（每 N 个 chunk 强制刷盘一次）
  private checkpointTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly checkpointIntervalMs: number;
  // info M8: 触发 checkpoint 的 chunk 数阈值
  private readonly checkpointEveryChunks: number;

  // info M8: 持久化失败兜底回调（可选）
  private failureHandler: PersistFailureHandler | null;

  // info P1-B: generation 计数器 — 每次 invalidate() 递增
  // info 持有旧 generation 的在途持久化操作检测到失配后立即终止，避免写入已被新流接管的 topic
  private generation = 0;

  constructor(
    backend: PersistenceBackend,
    id?: string,
    options?: {
      // info checkpoint 间隔（ms），默认 5000；0 表示禁用
      checkpointIntervalMs?: number;
      // info 每 N 个 chunk 强制 checkpoint，默认 50
      checkpointEveryChunks?: number;
      // info 持久化失败回调
      onFailure?: PersistFailureHandler;
    },
  ) {
    this.backend = backend;
    this.id = id || `persistence-listener-${Date.now()}`;
    this.checkpointIntervalMs = options?.checkpointIntervalMs ?? 5_000;
    this.checkpointEveryChunks = options?.checkpointEveryChunks ?? 50;
    this.failureHandler = options?.onFailure ?? null;
  }

  // info 创建 pending 占位符消息
  // info 在流开始前调用，返回消息 ID
  // info siblingsGroupId 可选，多模型并行时指定兄弟组 ID
  async createPlaceholder(topicId: string, parentId?: string, modelId?: string, siblingsGroupId?: string): Promise<string> {
    // info P1-B: 占位符创建即标志新流开始，bump generation 使上一个在途持久化作废
    this.generation++;
    const myGen = this.generation;

    const msg = await this.backend.createMessage({
      topicId,
      parentId,
      role: 'assistant',
      content: '',
      status: 'pending',
      modelId,
      siblingsGroupId,
    });

    // info P1-B: await 后若 generation 已变化（被并发流抢占），不绑定 messageId
    if (myGen !== this.generation) {
      aiLogger.warn(
        `[PersistenceListener] createPlaceholder 被并发流抢占，丢弃: topicId=${topicId}`,
      );
      return msg.id;
    }

    this.messageId = msg.id;
    this.accumulatedContent = '';
    // info 重置推理内容累积器
    this.accumulatedReasoning = '';
    // info 重置结构化 parts 累积器
    this.structuredParts = [];
    // info A8: 重置 Token 用量累积器
    this.accumulatedTokenUsage = null;
    // info M8: 记录起始时间，重置计时
    this.timings = { startedAt: Date.now(), chunkCount: 0 };
    // info M8: 启动周期性 checkpoint
    this.startPeriodicCheckpoint();
    aiLogger.info(`[PersistenceListener] 占位符创建: msgId=${msg.id}, topicId=${topicId}, gen=${myGen}`);
    return msg.id;
  }

  // info StreamListener.onChunk — 累积文本内容 + 捕获 Token 用量 + 捕获结构化 parts
  onChunk(payload: StreamChunkPayload): void {
    if (payload.chunk.type === 'text-delta') {
      // info M8: 首个 text-delta 记录 firstTokenAt
      if (!this.timings.firstTokenAt) {
        this.timings.firstTokenAt = Date.now();
      }
      this.accumulatedContent += payload.chunk.content;
    } else if (payload.chunk.type === 'token-usage') {
      // info A8: 捕获 token-usage chunk，保留最新值
      // info 多步工具循环中每步可能 emit 一次，最后一次为全量累加值
      this.accumulatedTokenUsage = {
        inputTokens: payload.chunk.inputTokens,
        outputTokens: payload.chunk.outputTokens,
        cachedTokens: payload.chunk.cachedTokens,
        reasoningTokens: payload.chunk.reasoningTokens,
        totalTokens: payload.chunk.totalTokens,
      };
    } else if (payload.chunk.type === 'think') {
      // info 捕获推理/思考内容，累积到 reasoning 累积器
      this.accumulatedReasoning += payload.chunk.content;
    } else if (payload.chunk.type === 'tool-call') {
      // info 捕获工具调用，立即创建 tool-call part
      // info toolCallId 使用 toolName + chunkCount 作为唯一标识（与 tool-result 配对）
      this.structuredParts.push({
        type: 'tool-call',
        toolCallId: `${payload.chunk.toolName}-${this.timings.chunkCount}`,
        toolName: payload.chunk.toolName,
        args: payload.chunk.args,
      });
    } else if (payload.chunk.type === 'tool-result') {
      // info 捕获工具结果，立即创建 tool-result part
      // info toolCallId 必须与对应 tool-call 一致，使用 toolName 索引配对最近的 tool-call
      const resultToolName = payload.chunk.toolName;
      const lastCall = [...this.structuredParts]
        .reverse()
        .find(
          (p): p is Extract<PersistentMessagePart, { type: 'tool-call' }> =>
            p.type === 'tool-call' && p.toolName === resultToolName,
        );
      this.structuredParts.push({
        type: 'tool-result',
        toolCallId: lastCall?.toolCallId ?? `${resultToolName}-${this.timings.chunkCount}`,
        toolName: resultToolName,
        // info 持久化结果限制在 2000 字符内，超出截断并标记（避免超大工具输出导致 DB 膨胀）
        result: (() => {
          const raw = typeof payload.chunk.result === 'string'
            ? payload.chunk.result
            : JSON.stringify(payload.chunk.result);
          return raw.length > 2000 ? raw.slice(0, 2000) + '\n...(结果已截断)' : raw;
        })(),
      });
    } else if (payload.chunk.type === 'error') {
      // info 捕获错误 chunk，立即创建 error part（携带结构化字段）
      this.structuredParts.push({
        type: 'error',
        message: payload.chunk.message,
        code: payload.chunk.code,
        retryable: payload.chunk.retryable,
        statusCode: payload.chunk.statusCode,
      });
    }
    this.timings.chunkCount++;

    // info M8: 每 checkpointEveryChunks 个 chunk 强制刷盘一次
    if (
      this.checkpointEveryChunks > 0 &&
      this.timings.chunkCount % this.checkpointEveryChunks === 0 &&
      this.messageId
    ) {
      this.checkpoint().catch((err) => this.handlePersistFailure('checkpoint', err));
    }
  }

  // info StreamListener.onDone — 标记消息完成
  async onDone(payload: StreamDonePayload): Promise<void> {
    if (!this.messageId) {
      return;
    }

    // info P1-B: 捕获当前 generation，await 后校验防止 stale write
    const myGen = this.generation;

    const finalContent = this.accumulatedContent || (
      typeof payload.finalMessage.content === 'string'
        ? payload.finalMessage.content
        : JSON.stringify(payload.finalMessage.content)
    );

    this.timings.completedAt = Date.now();
    this.stopPeriodicCheckpoint();

    // info A8: 使用 statsFromTerminal 组合 stats 补丁（tokenUsage + timings）
    const statsPatch = statsFromTerminal(this.timings, this.accumulatedTokenUsage);

    try {
      // info TD5: 移除 as Parameters<PersistenceBackend['updateMessage']>[1] 类型断言
      // info onPaused/onError/checkpoint 同结构调用均无需断言，此处属冗余防御性代码
      // info 若 TS 报错应优先考察 statsFromTerminal 返回类型是否采用 PersistentMessage 字段
      await this.backend.updateMessage(this.messageId, {
        content: finalContent,
        status: 'complete',
        parts: this.buildParts(),
        ...statsPatch,
      });

      // info P1-B: await 后校验 generation — 若已失效则丢弃本次写入日志
      if (myGen !== this.generation) {
        aiLogger.info(
          `[PersistenceListener] onDone generation 失配，丢弃 stale 写入: msgId=${this.messageId}`,
        );
        return;
      }

      aiLogger.info(
        `[PersistenceListener] 消息完成: msgId=${this.messageId}, ` +
          `chunks=${this.timings.chunkCount}, ` +
          `ttft=${this.timings.firstTokenAt ? this.timings.firstTokenAt - this.timings.startedAt : '?'}ms, ` +
          `total=${this.timings.completedAt - this.timings.startedAt}ms`,
      );
    } catch (err) {
      this.handlePersistFailure('update', err);
    }
  }

  // info StreamListener.onPaused — 标记消息中止
  async onPaused(_payload: StreamDonePayload): Promise<void> {
    if (!this.messageId) {
      return;
    }
    // info P1-B: 捕获 generation
    const myGen = this.generation;
    this.stopPeriodicCheckpoint();
    this.timings.completedAt = Date.now();

    // info A8: 使用 statsFromTerminal 组合 stats 补丁
    const statsPatch = statsFromTerminal(this.timings, this.accumulatedTokenUsage);

    try {
      await this.backend.updateMessage(this.messageId, {
        content: this.accumulatedContent,
        status: 'aborted',
        parts: this.buildParts(),
        ...statsPatch,
      });
      // info P1-B: await 后校验
      if (myGen !== this.generation) {
        aiLogger.info(
          `[PersistenceListener] onPaused generation 失配，丢弃: msgId=${this.messageId}`,
        );
        return;
      }
      aiLogger.info(`[PersistenceListener] 消息中止: msgId=${this.messageId}`);
    } catch (err) {
      this.handlePersistFailure('update', err);
    }
  }

  // info StreamListener.onError — 标记消息错误
  async onError(payload: StreamErrorPayload): Promise<void> {
    if (!this.messageId) {
      return;
    }
    // info P1-B: 捕获 generation
    const myGen = this.generation;
    this.stopPeriodicCheckpoint();
    this.timings.completedAt = Date.now();

    // info A8: 使用 statsFromTerminal 组合 stats 补丁
    const statsPatch = statsFromTerminal(this.timings, this.accumulatedTokenUsage);

    try {
      await this.backend.updateMessage(this.messageId, {
        content: this.accumulatedContent,
        status: 'error',
        parts: this.buildParts(),
        ...statsPatch,
      });
      // info P1-B: await 后校验
      if (myGen !== this.generation) {
        aiLogger.info(
          `[PersistenceListener] onError generation 失配，丢弃: msgId=${this.messageId}`,
        );
        return;
      }
      aiLogger.error(
        `[PersistenceListener] 消息错误: msgId=${this.messageId}, error=${payload.error.message}`,
      );
    } catch (err) {
      this.handlePersistFailure('update', err);
    }
  }

  // info StreamListener.isAlive — 存活检测
  isAlive(): boolean {
    return this.alive;
  }

  // info 销毁 Listener
  dispose(): void {
    this.alive = false;
    this.stopPeriodicCheckpoint();
  }

  // info P1-B: 作废当前 generation — 在途持久化操作 await 后检测到失配将终止
  // info 场景：用户切换会话 / 清空 topic / 触发新一轮流后，旧流仍在写入 → 调用此方法作废旧流
  invalidate(): void {
    this.generation++;
    aiLogger.info(
      `[PersistenceListener] invalidate: 新 generation=${this.generation}, msgId=${this.messageId}`,
    );
  }

  // info P1-B: 检测调用方持有的 generation 是否仍为当前活跃 generation
  // info 用法：const myGen = listener.captureGeneration(); ... await ...; if (!listener.isCurrentGeneration(myGen)) return;
  captureGeneration(): number {
    return this.generation;
  }

  // info P1-B: 判断给定 generation 是否为当前活跃 generation
  isCurrentGeneration(gen: number): boolean {
    return this.generation === gen;
  }

  // info 获取当前累积内容
  getAccumulatedContent(): string {
    return this.accumulatedContent;
  }

  // info 构建最终 parts 数组 — 从累积的 reasoning + content + structured parts 组装
  // info 顺序：reasoning（如有）→ text（如有）→ structured parts（tool-call/tool-result/error）
  private buildParts(): PersistentMessagePart[] | undefined {
    const parts: PersistentMessagePart[] = [];

    // info 推理/思考 part（如有累积内容）
    if (this.accumulatedReasoning) {
      parts.push({
        type: 'reasoning',
        text: this.accumulatedReasoning,
      });
    }

    // info 文本 part（如有累积内容）
    if (this.accumulatedContent) {
      parts.push({
        type: 'text',
        text: this.accumulatedContent,
      });
    }

    // info 结构化 parts（tool-call/tool-result/error，按到达顺序）
    parts.push(...this.structuredParts);

    return parts.length > 0 ? parts : undefined;
  }

  // info 获取当前消息 ID
  getMessageId(): string | null {
    return this.messageId;
  }

  // info M8: 获取语义计时信息（用于监控/QoS 分析）
  getTimings(): Readonly<PersistenceTimings> {
    return { ...this.timings };
  }

  // info A8: 获取累积的 Token 用量（用于监控/调试）
  getTokenUsage(): TokenUsage | null {
    return this.accumulatedTokenUsage;
  }

  // info M8: 周期性 checkpoint — 流式过程中定时刷盘，避免崩溃丢内容
  private startPeriodicCheckpoint(): void {
    if (this.checkpointIntervalMs <= 0) return;
    this.stopPeriodicCheckpoint();
    this.checkpointTimer = setInterval(() => {
      this.checkpoint().catch((err) => this.handlePersistFailure('checkpoint', err));
    }, this.checkpointIntervalMs);
    // info N10: unref 防止定时器阻止进程退出
    this.checkpointTimer.unref?.();
  }

  private stopPeriodicCheckpoint(): void {
    if (this.checkpointTimer) {
      clearInterval(this.checkpointTimer);
      this.checkpointTimer = null;
    }
  }

  // info M8: checkpoint — 将当前累积内容写入 backend（保持 pending 状态）
  private async checkpoint(): Promise<void> {
    if (!this.messageId) return;
    // info P1-B: 捕获 generation，await 后校验防止定时器触发 stale write
    const myGen = this.generation;
    await this.backend.updateMessage(this.messageId, {
      content: this.accumulatedContent,
    });
    if (myGen !== this.generation) {
      aiLogger.info(
        `[PersistenceListener] checkpoint generation 失配，丢弃: msgId=${this.messageId}`,
      );
      return;
    }
  }

  // info M8: 持久化失败兜底 — 调用 backend.markMessagesError 标记占位符为 error 状态
  // info 标记错误链路
  // info 然后调用 failureHandler 回调通知上层（路由到 StreamManager.broadcastTopicError）
  // info 修正 live renderer 状态：避免气泡永远显示成功 + 占位符行永远 pending
  private handlePersistFailure(phase: 'update' | 'checkpoint', error: unknown): void {
    aiLogger.error(
      `[PersistenceListener] 持久化失败 phase=${phase}, msgId=${this.messageId}: ` +
        `${error instanceof Error ? error.message : String(error)}`,
    );

    if (!this.messageId) return;

    // info A9: best-effort 标记占位符消息为 error 状态
    // info 防止重载后显示冻结的 loading 气泡（占位符行永远 pending）
    // info checkpoint 阶段失败不标记（内容仍在累积，流未结束）
    if (phase === 'update') {
      this.backend
        .markMessagesError([this.messageId])
        .catch((markErr) => {
          aiLogger.error(
            `[PersistenceListener] markMessagesError 失败: ` +
              `${markErr instanceof Error ? markErr.message : String(markErr)}`,
          );
        });
    }

    // info 调用 failureHandler 回调通知上层（路由到 StreamManager.broadcastTopicError）
    if (this.failureHandler) {
      try {
        this.failureHandler({
          messageId: this.messageId,
          phase,
          error,
          accumulatedContent: this.accumulatedContent,
        });
      } catch (handlerErr) {
        aiLogger.warn(
          `[PersistenceListener] failureHandler 抛错: ${handlerErr instanceof Error ? handlerErr.message : String(handlerErr)}`,
        );
      }
    }
  }
}
