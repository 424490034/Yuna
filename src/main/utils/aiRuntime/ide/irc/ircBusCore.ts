// info 进程级 IRC 总线核心：agent↔agent mailbox + waiter + fire-and-forget 投递（P3.2）
import { randomUUID } from 'node:crypto';

// info 邮箱容量（超出丢弃最旧）
export const IRC_MAILBOX_CAP = 100;

// info IRC 消息
export interface IrcMessage {
  // info 消息 id
  id: string;
  // info 发送 agent id
  from: string;
  // info 接收 agent id（"all" 由工具层展开）
  to: string;
  // info 正文
  body: string;
  // info 时间戳
  ts: number;
  // info 被回复消息 id
  replyTo?: string;
  // info 唤醒轮中转（回答性质，不作唤醒源）
  wakeRelay?: boolean;
}

// info 投递结果四态
export type IrcDeliveryOutcome = 'injected' | 'woken' | 'revived' | 'failed';

// info 单收件人投递回执
export interface IrcDeliveryReceipt {
  // info 收件人
  to: string;
  // info 结果态
  outcome: IrcDeliveryOutcome;
  // info 失败原因
  error?: string;
}

// info 投递目标解析结果
export interface IrcRecipientRef {
  // info 是否可投递（未注册/advisor/aborted 为 false）
  deliverable: boolean;
  // info 是否需先唤醒（parked）
  needsRevive?: boolean;
}

// info 投递目标适配（registry/lifecycle 注入；解耦总线与注册表）
export interface IrcDeliveryTarget {
  // info 解析收件人可投递性（undefined=未知）
  resolve(agentId: string): IrcRecipientRef | undefined;
  // info 唤醒/复活收件人；返回是否复活
  revive?(agentId: string): Promise<boolean>;
  // info 实时投递（busy/idle）；返回注入态
  deliver(agentId: string, message: IrcMessage): Promise<'injected' | 'woken'>;
  // info 主 UI relay（可选，展示用）
  relay?(message: IrcMessage): void;
}

// info 等待者
interface IrcWaiter {
  // info 发送人过滤
  from?: string;
  // info 命中回调
  resolve: (message: IrcMessage) => void;
}

// info 生成消息 id
function makeMessageId(): string {
  return `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
}

// info IRC 是否启用（设置开关：flat 键 `irc.enabled === false` 或对象形态 `settings.irc === false / {enabled:false}` 关闭；缺省启用）
export function isIrcEnabled(
  settings: Record<string, unknown> | undefined,
  taskDepth: number | undefined,
): boolean {
  // info 设置注册表 flat 键（cfg:// 可写路径）
  if (settings?.['irc.enabled'] === false) {
    return false;
  }
  const raw = settings?.irc;
  if (raw === false) {
    return false;
  }
  if (raw !== null && typeof raw === 'object' && (raw as { enabled?: unknown }).enabled === false) {
    return false;
  }
  // info 子代理深度门禁：负深度（非法）拒绝，其余放行
  return taskDepth === undefined || taskDepth >= 0;
}

// info 进程级 IRC 总线
export class IrcBus {
  // info 全局单例
  private static globalBus: IrcBus | undefined;

  // info 取全局单例
  static global(): IrcBus {
    if (!IrcBus.globalBus) {
      IrcBus.globalBus = new IrcBus();
    }
    return IrcBus.globalBus;
  }

  // info 重置全局单例（测试用）
  static resetGlobalForTests(): void {
    IrcBus.globalBus = undefined;
  }

  // info 收件人邮箱（cap IRC_MAILBOX_CAP）
  private readonly mailboxes = new Map<string, IrcMessage[]>();

  // info 各 agent 等待者队列
  private readonly waiters = new Map<string, IrcWaiter[]>();

  // info 最近一次成功投递时间（from→to→ts；sentSince 消费）
  private readonly lastSent = new Map<string, Map<string, number>>();

  // info 投递目标（装配侧注入）
  private target: IrcDeliveryTarget | undefined;

  // info 设置投递目标
  setDeliveryTarget(target: IrcDeliveryTarget | undefined): void {
    this.target = target;
  }

  // info 取邮箱快照（副本）
  mailbox(agentId: string): IrcMessage[] {
    return [...(this.mailboxes.get(agentId) ?? [])];
  }

  // info 未读计数
  unreadCount(agentId: string): number {
    return this.mailboxes.get(agentId)?.length ?? 0;
  }

  // info 自 sinceTs 起 from 是否成功发给过 to
  sentSince(from: string, to: string, sinceTs: number): boolean {
    const ts = this.lastSent.get(from)?.get(to);
    return ts !== undefined && ts >= sinceTs;
  }

  // info fire-and-forget 投递（成功实时投递不落邮箱；失败缓存等待后续 take/wait）
  async send(msg: Omit<IrcMessage, 'id' | 'ts'>, opts?: { suppressRelay?: boolean }): Promise<IrcDeliveryReceipt> {
    const message: IrcMessage = { ...msg, id: makeMessageId(), ts: Date.now() };
    const receipt = await this.deliver(message, opts);
    if (receipt.outcome !== 'failed') {
      let sent = this.lastSent.get(message.from);
      if (!sent) {
        sent = new Map();
        this.lastSent.set(message.from, sent);
      }
      sent.set(message.to, message.ts);
    }
    return receipt;
  }

  // info 等待收件（timeoutMs<=0 永久等待；signal 中止抛错）
  async wait(
    agentId: string,
    filter: { from?: string },
    timeoutMs: number,
    signal?: AbortSignal,
    options?: { drainPending?: boolean },
  ): Promise<IrcMessage | null> {
    if (signal?.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new Error('IRC wait aborted');
    }
    if (options?.drainPending !== false) {
      const pending = this.takeFromMailbox(agentId, filter.from);
      if (pending) {
        return pending;
      }
    }
    return new Promise<IrcMessage | null>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const waiter: IrcWaiter = {
        from: filter.from,
        resolve: (message) => {
          cleanup();
          resolve(message);
        },
      };
      const cleanup = (): void => {
        this.removeWaiter(agentId, waiter);
        if (timer) {
          clearTimeout(timer);
        }
        if (signal && onAbort) {
          signal.removeEventListener('abort', onAbort);
        }
      };
      const onAbort = (): void => {
        cleanup();
        reject(signal?.reason instanceof Error ? signal.reason : new Error('IRC wait aborted'));
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          cleanup();
          resolve(null);
        }, timeoutMs);
        timer.unref?.();
      }
      let list = this.waiters.get(agentId);
      if (!list) {
        list = [];
        this.waiters.set(agentId, list);
      }
      list.push(waiter);
    });
  }

  // info 取最旧待收消息（可选 from 过滤）
  take(agentId: string, from?: string): IrcMessage | undefined {
    return this.takeFromMailbox(agentId, from);
  }

  // info 执行一次投递
  private async deliver(
    message: IrcMessage,
    opts?: { suppressRelay?: boolean },
  ): Promise<IrcDeliveryReceipt> {
    const target = this.target;
    if (!target) {
      return { to: message.to, outcome: 'failed', error: 'IRC 投递目标未注入。' };
    }
    const ref = target.resolve(message.to);
    if (!ref || !ref.deliverable) {
      return { to: message.to, outcome: 'failed', error: `未知或不可投递的 agent "${message.to}"。` };
    }
    let revived = false;
    if (ref.needsRevive && target.revive) {
      try {
        revived = await target.revive(message.to);
      } catch (error) {
        return {
          to: message.to,
          outcome: 'failed',
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
    const waiter = this.takeMatchingWaiter(message.to, message.from);
    if (waiter) {
      waiter.resolve(message);
      if (!opts?.suppressRelay) {
        target.relay?.(message);
      }
      return { to: message.to, outcome: revived ? 'revived' : 'injected' };
    }
    try {
      const outcome = await target.deliver(message.to, message);
      if (!opts?.suppressRelay) {
        target.relay?.(message);
      }
      return { to: message.to, outcome: revived ? 'revived' : outcome };
    } catch (error) {
      // info 实时投递失败：缓存等待后续 take/wait；回执保持 failed
      this.enqueue(message);
      return {
        to: message.to,
        outcome: 'failed',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  // info 入邮箱（超 cap 丢最旧）
  private enqueue(message: IrcMessage): void {
    let mailbox = this.mailboxes.get(message.to);
    if (!mailbox) {
      mailbox = [];
      this.mailboxes.set(message.to, mailbox);
    }
    mailbox.push(message);
    if (mailbox.length > IRC_MAILBOX_CAP) {
      mailbox.shift();
    }
  }

  // info 取最旧匹配等待者（from 过滤）
  private takeMatchingWaiter(agentId: string, from: string): IrcWaiter | undefined {
    const waiters = this.waiters.get(agentId);
    if (!waiters) {
      return undefined;
    }
    const index = waiters.findIndex((waiter) => !waiter.from || waiter.from === from);
    if (index === -1) {
      return undefined;
    }
    const [waiter] = waiters.splice(index, 1);
    if (waiters.length === 0) {
      this.waiters.delete(agentId);
    }
    return waiter;
  }

  // info 移除等待者
  private removeWaiter(agentId: string, waiter: IrcWaiter): void {
    const waiters = this.waiters.get(agentId);
    if (!waiters) {
      return;
    }
    const index = waiters.indexOf(waiter);
    if (index !== -1) {
      waiters.splice(index, 1);
    }
    if (waiters.length === 0) {
      this.waiters.delete(agentId);
    }
  }

  // info 从邮箱取最旧消息（from 过滤）
  private takeFromMailbox(agentId: string, from?: string): IrcMessage | undefined {
    const mailbox = this.mailboxes.get(agentId);
    if (!mailbox || mailbox.length === 0) {
      return undefined;
    }
    const index = from ? mailbox.findIndex((msg) => msg.from === from) : 0;
    if (index === -1) {
      return undefined;
    }
    const [message] = mailbox.splice(index, 1);
    if (mailbox.length === 0) {
      this.mailboxes.delete(agentId);
    }
    return message;
  }
}
