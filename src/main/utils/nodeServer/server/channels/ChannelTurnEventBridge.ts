/**
 * ChannelTurnEventBridge — 渠道线程单轮事件桥
 *
 * 订阅线程事件，累计主代理正文增量，结束后批量出站；
 * 自动拒绝交互门，忽略子代理增量，并在完成/错误/超时后清理订阅与计时器。
 */

import type { StreamChunk } from './types';
import {
  asRecord,
  readText,
  isSubagentEvent,
  isStructuredPayload,
  resolveBridgeOutboundText,
  buildOutboundChunks,
  buildInteractionRelayRequest,
  rejectChannelInteraction,
  type ChannelTurnBridgeDeps,
  type ChannelTurnBridgeKind,
  type ChannelTurnBridgeResult,
  type ChannelTurnEventBridgeOptions,
  type ChannelInteractionEventType,
} from './channelTurnBridgeCore';
import { createChannelTurnBridgeDeps } from './channelTurnBridgeDefaults';

export {
  CHANNEL_TURN_ERROR_TEXT,
  CHANNEL_TURN_EMPTY_TEXT,
  CHANNEL_TURN_TIMEOUT_MS,
  CHANNEL_TURN_TIMEOUT_TEXT,
  type ChannelTurnBridgeDeps,
  type ChannelTurnBridgeKind,
  type ChannelTurnBridgeResult,
  type ChannelTurnEventBridgeOptions,
} from './channelTurnBridgeCore';

/** 渠道线程单轮事件桥 */
export class ChannelTurnEventBridge {
  /** 构造参数 */
  private readonly options: ChannelTurnEventBridgeOptions;
  /** 依赖 */
  private readonly deps: ChannelTurnBridgeDeps;
  /** 正文增量集合 */
  private chunks: StreamChunk[] = [];
  /** 正文累计 */
  private text = '';
  /** 记录到的错误 */
  private error = '';
  /** 是否已结算 */
  private settled = false;
  /** 取消订阅 */
  private unsubscribe: (() => void) | null = null;
  /** 超时计时器句柄 */
  private timeoutHandle: unknown = null;
  /** 结算回调 */
  private resolveCompletion: (result: ChannelTurnBridgeResult) => void =
    () => undefined;

  /** 单轮完成 Promise */
  readonly completion: Promise<ChannelTurnBridgeResult>;

  constructor(options: ChannelTurnEventBridgeOptions) {
    this.options = options;
    this.deps = options.deps ?? createChannelTurnBridgeDeps();
    this.completion = new Promise<ChannelTurnBridgeResult>((resolve) => {
      this.resolveCompletion = resolve;
    });
    this.unsubscribe = this.deps.subscribe(options.threadId, (payload) => {
      this.handlePayload(payload);
    });
    this.timeoutHandle = this.deps.scheduleTimeout(() => {
      void this.finalize('timeout');
    }, options.timeoutMs);
  }

  /** 分发单条线程事件 */
  private handlePayload(payload: unknown): void {
    const record = asRecord(payload);
    if (!record || this.settled) {
      return;
    }
    const type = readText(record, 'type');
    if (type === 'delta') {
      this.handleDelta(record);
    } else if (type === 'done') {
      this.handleDone(record);
    } else if (type === 'error') {
      this.handleError(record);
    } else if (
      type === 'tool_approval_request' ||
      type === 'user_input_request' ||
      type === 'plan_question_request'
    ) {
      // info hold 策略：门事件保持挂起（agentInteractionCore 阻塞等待），由宿主窗口按 threadId 快照呈现处理
      if (this.options.gatePolicy === 'hold') {
        return;
      }
      this.deps.scheduleTick(() => {
        if (this.settled) {
          return;
        }
        void this.relayOrReject(record, type);
      });
    }
  }

  /** 优先转发交互门；未接管时回退自动拒绝 */
  private async relayOrReject(
    record: Record<string, unknown>,
    type: ChannelInteractionEventType,
  ): Promise<void> {
    const relay = this.deps.relayInteraction;
    if (relay) {
      try {
        const handled = await relay(
          buildInteractionRelayRequest({
            record,
            type,
            chatId: this.options.externalChatId,
          }),
          this.options.adapter,
        );
        if (handled) {
          return;
        }
      } catch {
        // info 转发失败回退自动拒绝，避免轮次挂起
      }
    }
    if (this.settled) {
      return;
    }
    await rejectChannelInteraction({
      record,
      type,
      yunaWinId: this.options.yunaWinId,
      runChatRpcAction: this.deps.runChatRpcAction,
    });
  }

  /** 累计主代理正文增量（忽略子代理） */
  private handleDelta(record: Record<string, unknown>): void {
    if (isSubagentEvent(record)) {
      return;
    }
    const delta = readText(record, 'text');
    if (!delta) {
      return;
    }
    this.text += delta;
    this.chunks.push({ type: 'text-delta', textDelta: delta });
  }

  /** 处理完成事件：无增量时回退完成文本 */
  private handleDone(record: Record<string, unknown>): void {
    if (!this.text) {
      const doneText = readText(record, 'text');
      if (doneText && !isStructuredPayload(doneText)) {
        this.text = doneText;
        this.chunks.push({ type: 'text-delta', textDelta: doneText });
      }
    }
    void this.finalize('done');
  }

  /** 记录错误并延迟一 tick 收敛（等待同批 done 先到） */
  private handleError(record: Record<string, unknown>): void {
    const message = readText(record, 'message');
    if (message) {
      this.error = message;
    }
    this.deps.scheduleTick(() => {
      void this.finalize('error');
    });
  }

  /** 结算：清理资源并批量出站 */
  private async finalize(kind: ChannelTurnBridgeKind): Promise<void> {
    if (this.settled) {
      return;
    }
    this.settled = true;
    this.cleanup();
    const outboundText = resolveBridgeOutboundText({
      text: this.text,
      error: this.error,
      kind,
    });
    try {
      await this.deps.collectAndSend(
        buildOutboundChunks(this.chunks, outboundText),
        this.options.adapter,
        this.options.externalChatId,
        // info 错误/超时/空回复兜底提示不合成语音
        { suppressVoice: kind !== 'done' || this.error !== '' || this.chunks.length === 0 },
      );
    } catch {
      // info 出站失败不阻塞结算
    }
    this.resolveCompletion({
      ok: kind === 'done' && !this.error,
      text: outboundText,
      ...(this.error ? { error: this.error } : {}),
      ...(kind === 'timeout' ? { timedOut: true } : {}),
    });
  }

  /** 清理订阅与超时计时器 */
  private cleanup(): void {
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    if (this.timeoutHandle !== null) {
      this.deps.clearTimer(this.timeoutHandle);
      this.timeoutHandle = null;
    }
  }

  /** 派发失败时以错误兜底收敛 */
  fail(message?: string): void {
    if (message) {
      this.error = message;
    }
    void this.finalize('error');
  }
}
