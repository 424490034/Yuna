// info 进程级 IRC 邮箱与等待队列：消息分类、等待过滤、回复欠答与幂等取走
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
  // info 广播腿（不结束直接等待，也不结清直接提问）
  broadcast?: boolean;
  // info 进度注（随后仍有正式回复）
  progress?: boolean;
}

// info 等待过滤器：directOnly 跳过广播腿与进度注；repliesFrom 允许被问方的广播打断等待
export interface IrcWaitFilter {
  // info 仅收该发送方
  from?: string;
  // info 只收直接消息（跳过广播腿与进度注）
  directOnly?: boolean;
  // info directOnly 下仍接收这些被问方的广播
  repliesFrom?: readonly string[];
}

// info 等待参数
export interface IrcWaitOptions {
  // info 收件 agent id
  agentId: string;
  // info 等待过滤器
  filter: IrcWaitFilter;
  // info 超时（毫秒；<=0 永久等待）
  timeoutMs: number;
  // info 中止信号
  signal?: AbortSignal;
  // info 是否先取邮箱已有消息（缺省 true）
  drainPending?: boolean;
}

// info 等待者
interface IrcWaiter {
  // info 等待过滤器
  filter: IrcWaitFilter;
  // info 命中回调
  resolve: (message: IrcMessage) => void;
}

// info 判断消息是否满足等待过滤
function waitAccepts(filter: IrcWaitFilter, message: IrcMessage): boolean {
  if (filter.from !== undefined && message.from !== filter.from) {
    return false;
  }
  if (!filter.directOnly || (!message.broadcast && !message.progress)) {
    return true;
  }
  return !message.progress && (filter.repliesFrom?.includes(message.from) ?? false);
}

// info 生成消息 id
export function makeIrcMessageId(): string {
  return `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
}

// info 进程级邮箱与等待队列
export class IrcMailboxCore {
  // info 收件人邮箱（cap IRC_MAILBOX_CAP）
  private readonly mailboxes = new Map<string, IrcMessage[]>();
  // info 各 agent 等待者队列
  private readonly waiters = new Map<string, IrcWaiter[]>();

  // info 取邮箱快照（副本）
  mailbox(agentId: string): IrcMessage[] {
    return [...(this.mailboxes.get(agentId) ?? [])];
  }

  // info 未读计数
  unreadCount(agentId: string): number {
    return this.mailboxes.get(agentId)?.length ?? 0;
  }

  // info 等待收件（timeoutMs<=0 永久等待；signal 中止抛错）
  async wait(options: IrcWaitOptions): Promise<IrcMessage | null> {
    const { agentId, filter, timeoutMs, signal } = options;
    if (signal?.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new Error('IRC wait aborted');
    }
    if (options.drainPending !== false) {
      const pending = this.takeFromMailboxWhere(agentId, (message) => waitAccepts(filter, message));
      if (pending) {
        return pending;
      }
    }
    return new Promise<IrcMessage | null>((resolve, reject) => {
      let timer: NodeJS.Timeout | undefined;
      const waiter: IrcWaiter = {
        filter,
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
    return this.takeFromMailboxWhere(agentId, (message) => from === undefined || message.from === from);
  }

  // info 一次取走全部匹配消息（直接消息结束等待时带走全部排队；取走即消费）
  drain(agentId: string, filter: IrcWaitFilter = {}): IrcMessage[] {
    const mailbox = this.mailboxes.get(agentId);
    if (!mailbox || mailbox.length === 0) {
      return [];
    }
    const taken: IrcMessage[] = [];
    const kept: IrcMessage[] = [];
    for (const message of mailbox) {
      if (waitAccepts(filter, message)) {
        taken.push(message);
      } else {
        kept.push(message);
      }
    }
    if (taken.length === 0) {
      return [];
    }
    if (kept.length === 0) {
      this.mailboxes.delete(agentId);
    } else {
      this.mailboxes.set(agentId, kept);
    }
    // info 稳定按时间排序：同一毫秒内保持入队顺序
    taken.sort((left, right) => left.ts - right.ts);
    return taken;
  }

  // info 入邮箱（超 cap 丢最旧）
  enqueue(message: IrcMessage): void {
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

  // info 命中并移除最旧匹配等待者
  resolveWaiter(message: IrcMessage): ((message: IrcMessage) => void) | undefined {
    const waiters = this.waiters.get(message.to);
    if (!waiters) {
      return undefined;
    }
    const index = waiters.findIndex((waiter) => waitAccepts(waiter.filter, message));
    if (index === -1) {
      return undefined;
    }
    const [waiter] = waiters.splice(index, 1);
    if (waiters.length === 0) {
      this.waiters.delete(message.to);
    }
    return waiter.resolve;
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

  // info 从邮箱取最旧匹配消息
  private takeFromMailboxWhere(
    agentId: string,
    accepts: (message: IrcMessage) => boolean,
  ): IrcMessage | undefined {
    const mailbox = this.mailboxes.get(agentId);
    if (!mailbox || mailbox.length === 0) {
      return undefined;
    }
    const index = mailbox.findIndex(accepts);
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
