/** 将一次真实 IDE 模型请求接到 DSH 官方助手流与持久结算契约。 */
import { randomUUID } from 'node:crypto';
import { DshAssistantStreamSdkCollector } from '../../../../../../../shared/ide/dshAssistantStreamSdkCollector';
import type { DshSessionEventDraft } from '../../../../../../../shared/ide/dshSessionEventLog';
import type {
  DshAssistantLiveChunkEvent, DshSessionEvent,
} from '../../../../../../../shared/ide/dshSessionEventTypes';
import {
  publishDshHostAssistantLiveChunk,
  readDshHostSessionEvents,
} from './dshSessionEventAuthority';
import {
  emitCordisAgentAssistantStream,
  emitCordisSessionSettlement,
} from '../cordisEventBus';

/** 每条线程持续递增的助手帧修订号；revision 只用于进程内实时通知。 */
const revisions = new Map<string, number>();
/** 每条线程在宿主进程内的模型尝试计数器，与官方 attemptId 形态一致。 */
const attemptCounters = new Map<string, number>();

/** 分配下一条线程级模型尝试编号。 */
function nextAttemptNumber(threadId: string): number {
  const value = (attemptCounters.get(threadId) ?? 0) + 1;
  attemptCounters.set(threadId, value);
  return value;
}

/** 分配下一真实助手帧修订号。 */
function nextRevision(threadId: string): number {
  const value = (revisions.get(threadId) ?? 0) + 1;
  revisions.set(threadId, value);
  return value;
}

/** 一次模型尝试的宿主身份与模型来源。 */
export interface DshAssistantAttemptHostOptions {
  readonly threadId: string;
  readonly cwd?: string;
  readonly attemptId?: string;
  readonly messageId?: string;
  readonly turn: number;
  readonly step: number;
  readonly provider: string;
  readonly model: string;
}

/** 单次物理模型请求的 DSH 官方事件出口。 */
export class DshAssistantAttemptHost {
  readonly attemptId: string;
  /** 本次尝试开始时间（供 request-finish 载荷使用） */
  readonly startedAt: number;
  private readonly messageId: string;
  private readonly collector: DshAssistantStreamSdkCollector;
  private readonly nextRevision: () => number;
  private chunkIndex = 0;
  private presentationCursor: number | undefined;
  private transientIndex = 0;
  private started = false;
  private settled = false;

  constructor(private readonly options: DshAssistantAttemptHostOptions) {
    this.attemptId = options.attemptId ?? `${options.threadId}:${nextAttemptNumber(options.threadId)}`;
    this.startedAt = Date.now();
    this.messageId = options.messageId ?? randomUUID();
    this.nextRevision = (): number => nextRevision(options.threadId);
    this.collector = new DshAssistantStreamSdkCollector((accepted) => {
      this.publishLiveChunk(accepted.time, accepted.chunk);
    });
  }

  /** 发出官方 start 帧；必须早于第一条已接受模型块。 */
  start(): void {
    if (this.started) return;
    this.started = true;
    emitCordisAgentAssistantStream({
      threadId: this.options.threadId,
      ...(this.options.cwd === undefined ? {} : { cwd: this.options.cwd }),
      frame: {
        type: 'start',
        attemptId: this.attemptId,
        revision: this.nextRevision(),
        turn: this.options.turn,
        step: this.options.step,
      },
    });
  }

  /** 只观察适配器实际收到的原始模型事件。 */
  observe(part: unknown, time: number): void {
    if (this.settled) return;
    this.collector.observe(part, time);
  }

  /** 按真实终止原因结算正常结束的模型尝试。 */
  settleCompleted(time: number): DshSessionEvent {
    this.collector.finalize(time);
    const finish = this.collector.finish;
    if (finish.kind === 'error' || finish.kind === 'aborted') return this.settleAttempt();
    return this.settleMessage(false);
  }

  /** 用户真正取消时按官方规则保留安全可投影的正文与推理前缀。 */
  settleInterrupted(time: number): DshSessionEvent {
    this.collector.finalize(time);
    const content = this.collector.interruptedBlocks();
    if (content.length > 0) return this.settleMessage(true, content);
    return this.settleAttempt();
  }

  /** 流仅含失败或无安全内容时提交不含消息的尝试事实。 */
  settleAttempt(): DshSessionEvent {
    const draft: DshSessionEventDraft = {
      type: 'assistant/attempt',
      time: Date.now(),
      data: {
        turn: this.options.turn,
        step: this.options.step,
        stream: this.collector.snapshotStream(),
      },
    };
    return this.commit(draft);
  }

  /** 提交成功或中断的助手消息。 */
  private settleMessage(
    interrupted: boolean,
    content = this.collector.blocks(),
  ): DshSessionEvent {
    const replayState = this.collector.replayState;
    const usage = this.collector.usage;
    const draft: DshSessionEventDraft = {
      type: 'assistant/message',
      time: Date.now(),
      surfaceOp: 'append',
      data: {
        turn: this.options.turn,
        step: this.options.step,
        message: {
          id: this.messageId,
          role: 'assistant',
          content,
          source: {
            kind: 'model',
            provider: this.options.provider,
            model: this.options.model,
            ...(replayState === undefined ? {} : { replayState }),
          },
        },
        ...(usage === undefined ? {} : { usage }),
        ...(interrupted ? { interrupted: true } : {}),
        stream: this.collector.snapshotStream(),
      },
    };
    return this.commit(draft);
  }

  /** 将持久结算与同一 seq 的插件通知一次收口。 */
  private commit(draft: DshSessionEventDraft): DshSessionEvent {
    if (this.settled) throw new Error('dsh-assistant-attempt-already-settled');
    this.settled = true;
    try {
      const committed = emitCordisSessionSettlement({
        threadId: this.options.threadId,
        ...(this.options.cwd === undefined ? {} : { cwd: this.options.cwd }),
        attemptId: this.attemptId,
        draft,
      });
      emitCordisAgentAssistantStream({
        threadId: this.options.threadId,
        ...(this.options.cwd === undefined ? {} : { cwd: this.options.cwd }),
        frame: {
          type: 'end',
          attemptId: this.attemptId,
          revision: this.nextRevision(),
          index: this.chunkIndex,
          outcome: {
            kind: 'committed',
            eventType: draft.type as 'assistant/message' | 'assistant/attempt',
            seq: committed.seq,
          },
        },
      });
      return committed;
    } catch (error: unknown) {
      emitCordisAgentAssistantStream({
        threadId: this.options.threadId,
        ...(this.options.cwd === undefined ? {} : { cwd: this.options.cwd }),
        frame: {
          type: 'end',
          attemptId: this.attemptId,
          revision: this.nextRevision(),
          index: this.chunkIndex,
          outcome: { kind: 'abandoned' },
        },
      });
      throw error;
    }
  }

  /** 按 durable cursor 与实时行密度构造官方客户端瞬态排序号。 */
  private publishLiveChunk(time: number, chunk: DshAssistantLiveChunkEvent['data']['chunk']): void {
    const events = readDshHostSessionEvents(this.options.threadId);
    const durableCursor = events.at(-1)?.seq ?? -1;
    if (durableCursor !== this.presentationCursor) {
      this.presentationCursor = durableCursor;
      this.transientIndex = 0;
    }
    this.transientIndex += 1;
    const seq = durableCursor + 1 - 1 / (this.transientIndex + 1);
    const event: DshAssistantLiveChunkEvent = {
      type: 'assistant/live-chunk',
      seq,
      time,
      data: {
        attemptId: this.attemptId,
        turn: this.options.turn,
        step: this.options.step,
        chunk,
      },
    };
    publishDshHostAssistantLiveChunk(this.options.threadId, event);
    emitCordisAgentAssistantStream({
      threadId: this.options.threadId,
      ...(this.options.cwd === undefined ? {} : { cwd: this.options.cwd }),
      frame: {
        type: 'chunk',
        attemptId: this.attemptId,
        revision: this.nextRevision(),
        index: this.chunkIndex,
        time,
        chunk,
      },
    });
    this.chunkIndex += 1;
  }
}
