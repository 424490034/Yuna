// info 进程级 IRC 总线：agent↔agent 投递 + 邮箱等待（邮箱状态见 ircMailboxCore）
import {
  IrcMailboxCore,
  makeIrcMessageId,
  type IrcMessage,
  type IrcWaitFilter,
  type IrcWaitOptions,
} from './ircMailboxCore';
import { IrcReplyTracker } from './ircReplyTrackerCore';

export type { IrcMessage, IrcWaitFilter, IrcWaitOptions } from './ircMailboxCore';
export { IRC_MAILBOX_CAP } from './ircMailboxCore';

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

// info 跨实例路由钩子：返回投递承诺表示远端目标；undefined 表示继续本地投递
export type IrcRemoteRouter = (message: IrcMessage) => Promise<IrcDeliveryReceipt> | undefined;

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

  // info 邮箱与等待队列
  private readonly box = new IrcMailboxCore();

  // info 回复状态跟踪（直接提问欠答 / 进度承诺 / 回复结清）
  private readonly tracker = new IrcReplyTracker();

  // info 投递目标（装配侧注入）
  private target: IrcDeliveryTarget | undefined;

  // info 跨实例路由钩子（mesh 装配侧注入；缺省纯本地总线）
  private remoteRouter: IrcRemoteRouter | undefined;

  // info 设置投递目标
  setDeliveryTarget(target: IrcDeliveryTarget | undefined): void {
    this.target = target;
  }

  // info 设置跨实例路由钩子（undefined 恢复纯本地总线）
  setRemoteRouter(router: IrcRemoteRouter | undefined): void {
    this.remoteRouter = router;
  }

  // info 取邮箱快照（副本）
  mailbox(agentId: string): IrcMessage[] {
    return this.box.mailbox(agentId);
  }

  // info 未读计数
  unreadCount(agentId: string): number {
    return this.box.unreadCount(agentId);
  }

  // info 取 from 最近一次成功发给 to 的时刻（无投递返回 undefined）
  lastMessageAt(from: string, to: string): number | undefined {
    return this.tracker.lastMessageAt(from, to);
  }

  // info 自 sinceTs 起 from 是否成功发给过 to
  sentSince(from: string, to: string, sinceTs: number): boolean {
    return this.tracker.sentSince(from, to, sinceTs);
  }

  // info 列出 sinceTs 起仍未获回复的直接提问
  unansweredSends(
    from: string,
    sinceTs: number,
  ): Array<{ to: string; sentAt: number; promised: boolean }> {
    return this.tracker.unansweredSends(from, sinceTs);
  }

  // info 把子任务结算记作 from 对 to 的回复
  recordReply(from: string, to: string): void {
    this.tracker.recordReply(from, to);
  }

  // info fire-and-forget 投递（成功实时投递不落邮箱；失败缓存等待后续 take/wait）
  async send(
    msg: Omit<IrcMessage, 'id' | 'ts'>,
    opts?: { suppressRelay?: boolean },
  ): Promise<IrcDeliveryReceipt> {
    const message: IrcMessage = { ...msg, id: makeIrcMessageId(), ts: Date.now() };
    // info 投递前取序号：投递期间发出的回复仍排在本条之后
    const mark = this.tracker.nextMark(message.ts);
    const receipt = await this.deliver(message, opts);
    if (receipt.outcome !== 'failed') {
      this.tracker.recordDelivery(message, mark);
    }
    return receipt;
  }

  // info 等待收件（timeoutMs<=0 永久等待；signal 中止抛错）
  wait(options: IrcWaitOptions): Promise<IrcMessage | null> {
    return this.box.wait(options);
  }

  // info 取最旧待收消息（可选 from 过滤）
  take(agentId: string, from?: string): IrcMessage | undefined {
    return this.box.take(agentId, from);
  }

  // info 一次取走全部匹配消息
  drain(agentId: string, filter: IrcWaitFilter = {}): IrcMessage[] {
    return this.box.drain(agentId, filter);
  }

  // info 询问跨实例路由：未接入或本地目标返回 undefined
  private routeRemote(message: IrcMessage): Promise<IrcDeliveryReceipt> | undefined {
    const router = this.remoteRouter;
    if (!router) {
      return undefined;
    }
    try {
      return router(message);
    } catch (error) {
      // info 路由钩子异常不得拖垮本地总线
      return Promise.resolve({
        to: message.to,
        outcome: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // info 执行一次投递
  private async deliver(
    message: IrcMessage,
    opts?: { suppressRelay?: boolean },
  ): Promise<IrcDeliveryReceipt> {
    // info 远端目标优先走 mesh；钩子只对已知远端地址返回承诺
    const remote = this.routeRemote(message);
    if (remote) {
      try {
        return await remote;
      } catch (error) {
        // info 远端路由异常转失败回执，避免拖垮本地总线调用方
        return {
          to: message.to,
          outcome: 'failed',
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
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
    const resolveWaiter = this.box.resolveWaiter(message);
    if (resolveWaiter) {
      resolveWaiter(message);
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
      this.box.enqueue(message);
      return {
        to: message.to,
        outcome: 'failed',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}
