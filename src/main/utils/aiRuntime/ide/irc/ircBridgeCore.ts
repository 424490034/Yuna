// info 会话侧 IRC 队列与投递桥核心（P3.2）：busy 中断 / 步边界旁注 / 池化期暂存唤醒
// info 队列三态：interrupts（busy 中断，下轮注入）/ asides（步边界旁注）/ deferredWakes（池化契约期暂存）

// info 排队的 IRC 记录（投递桥消费的最小形状）
export interface IrcQueuedRecord {
  // info 消息 id
  id: string;
  // info 发送 agent id
  from: string;
  // info 接收 agent id
  to: string;
  // info 正文
  body: string;
  // info 时间戳
  ts: number;
  // info 被回复消息 id
  replyTo?: string;
  // info 唤醒轮中转
  wakeRelay?: boolean;
}

// info 父代理 steer 消息的中断包头（等待被打断，立即读取正文）
export const PARENT_IRC_STEER_HEADER = '[Wait interrupted by message]';

// info 父代理 steer 渲染输入
export interface ParentIrcSteerInput {
  // info 父代理 id（来源锚点）
  from: string;
  // info 父代理正文
  message: string;
}

/**
 * 渲染父代理→子代理 steer 文本：保留中断包头与 parent 来源标签；
 * 子代理按父代理 steer 纳入当前工作，需要回应时经发送通道回给父代理。
 */
export function formatParentIrcSteer(input: ParentIrcSteerInput): string {
  return [
    PARENT_IRC_STEER_HEADER,
    `<irc from="parent" agent="${input.from}">`,
    input.message,
    '</irc>',
  ].join('\n');
}

// info 投递桥宿主（会话侧能力借用）
export interface IrcBridgeHost {
  // info 会话是否已释放
  isDisposed(): boolean;
  // info 是否有进行中流（busy）
  isStreaming(): boolean;
  // info 是否处于 plan 只读模式
  planModeEnabled(): boolean;
  // info 轮内 steer（父代理消息抢占注入）
  steer(record: IrcQueuedRecord): void;
  // info plan 模式追加消息
  appendMessage(record: IrcQueuedRecord): void;
  // info 唤醒新轮
  wakeForIrc(records: IrcQueuedRecord[]): void;
  // info 展示用 relay（不持久化）
  relay(record: IrcQueuedRecord): void;
}

// info 投递结果（injected=已注入上下文 / woken=唤醒新轮）
export type IrcDeliverOutcome = 'injected' | 'woken';

// info 队列快照（会话边界切换用）
export interface IrcPendingSnapshot {
  // info 中断队列
  interrupts: IrcQueuedRecord[];
  // info 旁注队列
  asides: IrcQueuedRecord[];
  // info 暂存唤醒队列
  deferredWakes: IrcQueuedRecord[];
}

// info 会话侧 IRC 投递桥
export class IrcBridgeCore {
  // info busy 中断队列
  private interrupts: IrcQueuedRecord[] = [];
  // info 步边界旁注队列
  private asides: IrcQueuedRecord[] = [];
  // info 池化契约期暂存唤醒
  private deferredWakes: IrcQueuedRecord[] = [];

  constructor(private readonly host: IrcBridgeHost) {}

  // info 是否有待中断
  hasInterrupts(): boolean {
    return this.interrupts.length > 0;
  }

  // info 是否有待注入旁注
  hasAsides(): boolean {
    return this.asides.length > 0;
  }

  // info 是否仍有未投递记录
  hasPending(): boolean {
    return this.interrupts.length > 0 || this.asides.length > 0 || this.deferredWakes.length > 0;
  }

  // info 取出全部待注入记录（interrupts 先于 asides）
  drainPending(): IrcQueuedRecord[] {
    const records = [...this.interrupts, ...this.asides];
    this.interrupts = [];
    this.asides = [];
    return records;
  }

  // info 暂存全部队列并清空（会话边界切换用）
  clearPending(): IrcPendingSnapshot {
    const snapshot: IrcPendingSnapshot = {
      interrupts: this.interrupts,
      asides: this.asides,
      deferredWakes: this.deferredWakes,
    };
    this.interrupts = [];
    this.asides = [];
    this.deferredWakes = [];
    return snapshot;
  }

  // info 回滚恢复队列（快照记录前置于当前队列）
  restorePending(snapshot: IrcPendingSnapshot): void {
    this.interrupts = [...snapshot.interrupts, ...this.interrupts];
    this.asides = [...snapshot.asides, ...this.asides];
    this.deferredWakes = [...snapshot.deferredWakes, ...this.deferredWakes];
  }

  // info 入步边界旁注队列
  queueAside(records: readonly IrcQueuedRecord[]): void {
    this.asides.push(...records);
  }

  // info 入池化期暂存唤醒队列
  queueDeferredWake(records: readonly IrcQueuedRecord[]): void {
    this.deferredWakes.push(...records);
  }

  // info 取出暂存唤醒记录（池化契约解除后按序回放）
  drainDeferredWakes(): IrcQueuedRecord[] {
    const records = this.deferredWakes;
    this.deferredWakes = [];
    return records;
  }

  // info 投递一条 IRC 记录（busy 中断 / plan 追加 / 唤醒新轮）
  async deliver(record: IrcQueuedRecord, opts?: { fromParent?: boolean }): Promise<IrcDeliverOutcome> {
    if (this.host.isDisposed()) {
      throw new Error('收件会话已释放。');
    }
    const streaming = this.host.isStreaming();
    if (streaming) {
      if (opts?.fromParent) {
        // info 父代理消息按 parent-irc 分包后轮内 steer，relay 仍展示原文
        this.host.steer({
          ...record,
          body: formatParentIrcSteer({ from: record.from, message: record.body }),
        });
      } else {
        this.interrupts.push(record);
      }
      this.host.relay(record);
      return 'injected';
    }
    if (this.host.planModeEnabled()) {
      this.host.appendMessage(record);
      this.host.relay(record);
      return 'injected';
    }
    this.host.wakeForIrc([record]);
    this.host.relay(record);
    return 'woken';
  }
}

// info UI relay：展示用 IRC 中转（不持久化，仅转发宿主窗口）
export function relayIrcMessage(host: IrcBridgeHost, record: IrcQueuedRecord): void {
  host.relay(record);
}
