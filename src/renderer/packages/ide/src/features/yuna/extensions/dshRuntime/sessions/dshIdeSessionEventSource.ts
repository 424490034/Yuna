/** 将 IDE 持久事件页与实时通知投影为可观察的 DSH 事件窗口。 */
import {
  parseDshSessionEventNotification, parseDshSessionEventPageResponse,
  type DshSessionEventNotification,
} from '../../../../../../../../../shared/ide/dshSessionEventProtocol';
import type {
  DshEventWindowChange, DshEventWindowSnapshot, DshSessionEvent,
  DshSessionEventEntry,
} from '../../../../../../../../../shared/ide/dshSessionEventTypes';
import { DSH_SESSION_EVENT_PAGE_LIMIT_MAX } from '../../../../../../../../../shared/ide/dshSessionEventWindow';
import { notifySubscribers } from '../../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';
import type { DshSessionEventSource } from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshSessionScopeTypes';

/** 事件窗口依赖的 IDE IPC 通道。 */
export interface DshIdeSessionEventHost {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  subscribeChat(callback: (payload: unknown) => void): () => void;
}

/** 读取窗口内最后一个持久事件序号。 */
function readLastDurableSeq(entries: readonly DshSessionEventEntry[]): number | undefined {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry.type === 'event') return entry.event.seq;
  }
  return undefined;
}

/** 判断窗口是否已经包含指定持久事件。 */
function hasDurableSeq(entries: readonly DshSessionEventEntry[], seq: number): boolean {
  return entries.some(entry => entry.type === 'event' && entry.event.seq === seq);
}

/** 读取窗口头部最早持久事件序号。 */
function readFirstDurableSeq(entries: readonly DshSessionEventEntry[]): number | undefined {
  for (const entry of entries) {
    if (entry.type === 'event') return entry.event.seq;
  }
  return undefined;
}

/** 已由宿主返回、等待插件消费的较早连续页。 */
interface OlderHistoryRequest {
  readonly generation: number;
  readonly pagingEpoch: number;
  readonly beforeSeq: number;
  promise: Promise<void> | null;
  page: { readonly entries: readonly DshSessionEventEntry[]; readonly hasMore: boolean } | null;
  consuming: boolean;
}

/** 构造初始空窗口。 */
function initialWindow(): DshEventWindowSnapshot {
  return {
    entries: [], hasMore: false, revision: 0,
    change: { kind: 'replace', entries: [] },
  };
}

/** IDE 线程事件源；仅在存在监听者时连接实时通知，并在重连时修复完整基线。 */
export class DshIdeSessionEventSource implements DshSessionEventSource {
  private readonly listeners = new Set<() => void>();
  private snapshot: DshEventWindowSnapshot = initialWindow();
  private unsubscribeChat?: () => void;
  private refreshing = false;
  private generation = 0;
  private buffered: DshSessionEventNotification[] = [];
  private retryTimer?: ReturnType<typeof setTimeout>;
  private disposed = false;
  private opened = false;
  private pagingEpoch = 0;
  private olderRequest: OlderHistoryRequest | null = null;
  private jumpPromise: Promise<void> | null = null;
  private jumpTargetSeq: number | null = null;

  constructor(
    private readonly sessionId: string,
    private readonly host: DshIdeSessionEventHost,
  ) {}

  /** 返回稳定快照引用，没有变化时不制造新对象。 */
  getSnapshot(): DshEventWindowSnapshot { return this.snapshot; }

  /** 注册观察者；首个监听者负责建立权威基线。 */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.connect();
    return (): void => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.disconnect();
    };
  }

  /** 用完整连续窗口替换本地状态。 */
  replace(entries: readonly DshSessionEventEntry[], hasMore: boolean): void {
    this.publish(entries, hasMore, { kind: 'replace', entries });
  }

  /** 在窗口头部拼接较早的连续页。 */
  prepend(entries: readonly DshSessionEventEntry[], hasMore: boolean): void {
    this.publish([...entries, ...this.snapshot.entries], hasMore, { kind: 'prepend', entries });
  }

  /** 追加一个连续事件条目。 */
  append(entry: DshSessionEventEntry): void {
    this.publish([...this.snapshot.entries, entry], this.snapshot.hasMore, { kind: 'append', entries: [entry] });
  }

  /** 移除一次助手尝试的瞬时条目，并按序号插入已提交的持久条目。 */
  settleAssistant(attemptId: string, entry?: { readonly type: 'event'; readonly event: DshSessionEvent }): void {
    this.publishSettlement(attemptId, entry);
  }

  /** 读取并暂存一页更早的权威历史；默认在成功后立即消费。 */
  async loadOlder(options?: { deferConsumption?: boolean }): Promise<void> {
    const request = this.prepareOlder();
    if (request?.promise === null || request?.promise === undefined) return;
    await request.promise;
    if (this.olderRequest === request && request.page !== null
      && options?.deferConsumption !== true) this.consumeOlder();
  }

  /** 建立或复用正在读取的旧页请求，确保并发调用共享同一个异步结果。 */
  private prepareOlder(): OlderHistoryRequest | null {
    if (this.olderRequest !== null) return this.olderRequest;
    if (this.disposed || !this.opened || !this.snapshot.hasMore || this.jumpPromise !== null) return null;
    const beforeSeq = readFirstDurableSeq(this.snapshot.entries);
    if (beforeSeq === undefined) return null;
    const generation = this.generation;
    const pagingEpoch = this.pagingEpoch;
    const request: OlderHistoryRequest = {
      generation, pagingEpoch, beforeSeq, promise: null, page: null, consuming: false,
    };
    this.olderRequest = request;
    request.promise = (async (): Promise<void> => {
      const page = await this.fetchOlderPage(beforeSeq, generation, pagingEpoch);
      if (this.olderRequest !== request) return;
      if (page === null) {
        this.olderRequest = null;
        return;
      }
      request.page = page;
    })();
    return request;
  }

  /** 将已经暂存且仍与窗口首部连续的旧页原子前置。 */
  consumeOlder(): boolean {
    const request = this.olderRequest;
    if (request === null || request.page === null || request.consuming || !this.opened
      || request.generation !== this.generation || request.pagingEpoch !== this.pagingEpoch) return false;
    const page = request.page;
    const firstSeq = readFirstDurableSeq(this.snapshot.entries);
    if (page.entries.length === 0) {
      if (page.hasMore || firstSeq === undefined) {
        this.olderRequest = null;
        return false;
      }
      request.consuming = true;
      try {
        this.publish([...this.snapshot.entries], false, { kind: 'prepend', entries: [] });
        return true;
      } finally {
        if (this.olderRequest === request) this.olderRequest = null;
      }
    }
    const last = page.entries.at(-1);
    if (firstSeq === undefined || last?.type !== 'event' || last.event.seq + 1 !== firstSeq) {
      this.olderRequest = null;
      return false;
    }
    request.consuming = true;
    try {
      this.publish([...page.entries, ...this.snapshot.entries], page.hasMore, {
        kind: 'prepend', entries: page.entries,
      });
      return true;
    } finally {
      if (this.olderRequest === request) this.olderRequest = null;
    }
  }

  /** 连续向后读取权威页，直到可见窗口覆盖目标序号或历史耗尽。 */
  loadThrough(seq: number): Promise<void> {
    if (this.olderRequest?.page) this.consumeOlder();
    if (this.olderRequest !== null) return Promise.resolve();
    const firstSeq = readFirstDurableSeq(this.snapshot.entries);
    if (this.disposed || !this.opened || !this.snapshot.hasMore || firstSeq === undefined
      || firstSeq <= seq) return Promise.resolve();
    if (this.jumpPromise !== null) {
      this.jumpTargetSeq = Math.min(this.jumpTargetSeq ?? seq, seq);
      return this.jumpPromise;
    }
    const generation = this.generation;
    const pagingEpoch = this.pagingEpoch;
    this.jumpTargetSeq = seq;
    const pages: (readonly DshSessionEventEntry[])[] = [];
    let pageHasMore = false;
    let beforeSeq = firstSeq;
    const jumpRef: { value?: Promise<void> } = {};
    const jump = (async (): Promise<void> => {
      try {
        while (this.jumpTargetSeq !== null && beforeSeq > this.jumpTargetSeq) {
          if (!this.isPagingCurrent(generation, pagingEpoch)) return;
          const page = await this.fetchOlderPage(beforeSeq, generation, pagingEpoch);
          if (page === null || !this.isPagingCurrent(generation, pagingEpoch)) return;
          if (page.entries.length === 0) {
            if (page.hasMore) return;
            pages.push(page.entries);
            pageHasMore = false;
            return;
          }
          const pageFirst = page.entries[0]?.event.seq;
          const pageLast = page.entries.at(-1)?.event.seq;
          if (pageFirst === undefined || pageLast === undefined || pageLast + 1 !== beforeSeq
            || pageFirst >= beforeSeq) return;
          pages.unshift(page.entries);
          beforeSeq = pageFirst;
          pageHasMore = page.hasMore;
          if (!page.hasMore) break;
        }
      } catch (error) {
        if (!this.disposed) console.error(`[dsh-session] loadThrough failed for "${this.sessionId}"`, error);
      }
      finally {
        if (pages.length > 0 && this.isPagingCurrent(generation, pagingEpoch)
          && readFirstDurableSeq(this.snapshot.entries) === firstSeq) {
          const older = pages.flat();
          const last = older.at(-1);
          if (older.length === 0 || (last?.type === 'event' && last.event.seq + 1 === firstSeq)) {
            this.publish([...older, ...this.snapshot.entries], pageHasMore, {
              kind: 'prepend', entries: older,
            });
          }
        }
        if (this.jumpPromise === jumpRef.value) {
          this.jumpPromise = null;
          this.jumpTargetSeq = null;
        }
      }
    })();
    jumpRef.value = jump;
    this.jumpPromise = jump;
    return jump;
  }

  /** 结束所有订阅与尚未完成的基线请求。 */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disconnect();
    this.listeners.clear();
  }

  /** 建立通知订阅后再拉取基线，期间的实时通知按到达顺序缓冲。 */
  private connect(): void {
    if (this.disposed || this.unsubscribeChat !== undefined || this.refreshing) return;
    this.unsubscribeChat = this.host.subscribeChat(payload => this.onNotification(payload));
    this.requestBaseline();
  }

  /** 没有消费者时释放平台订阅并忽略所有过期响应。 */
  private disconnect(): void {
    this.generation += 1;
    this.opened = false;
    this.pagingEpoch += 1;
    this.olderRequest = null;
    this.jumpTargetSeq = null;
    this.refreshing = false;
    this.buffered = [];
    if (this.retryTimer !== undefined) clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.unsubscribeChat?.();
    this.unsubscribeChat = undefined;
  }

  /** 调度一次权威基线读取；重复调度复用正在执行的请求。 */
  private requestBaseline(): void {
    if (this.disposed || this.refreshing || this.listeners.size === 0) return;
    if (this.retryTimer !== undefined) clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.refreshing = true;
    const generation = this.generation;
    void this.host.invoke('dsh:readSessionEvents', { threadId: this.sessionId }).then(response => {
      if (this.disposed || generation !== this.generation || this.listeners.size === 0) return;
      const parsed = parseDshSessionEventPageResponse(response);
      if (!parsed.ok) throw new Error(parsed.error);
      this.refreshing = false;
      this.opened = true;
      this.pagingEpoch += 1;
      this.olderRequest = null;
      this.jumpTargetSeq = null;
      this.replace(parsed.window.entries, parsed.window.hasMore);
      const buffered = this.buffered;
      this.buffered = [];
      for (const notification of buffered) this.applyNotification(notification);
    }).catch(error => {
      if (this.disposed || generation !== this.generation || this.listeners.size === 0) return;
      this.refreshing = false;
      console.error(`[dsh-session] event baseline failed for "${this.sessionId}"`, error);
      if (this.unsubscribeChat !== undefined) {
        this.retryTimer = setTimeout(() => this.requestBaseline(), 250);
      }
    });
  }

  /** 判断异步历史请求是否仍属于当前已连接窗口。 */
  private isPagingCurrent(generation: number, pagingEpoch: number): boolean {
    return !this.disposed && this.opened && generation === this.generation
      && pagingEpoch === this.pagingEpoch;
  }

  /** 按日志长度向主进程请求较早连续页；失败保持现有窗口不变。 */
  private async fetchOlderPage(
    beforeSeq: number,
    generation: number,
    pagingEpoch: number,
  ): Promise<{ readonly entries: readonly DshSessionEventEntry[]; readonly hasMore: boolean } | null> {
    const fromSeq = Math.max(0, beforeSeq - DSH_SESSION_EVENT_PAGE_LIMIT_MAX);
    const limit = beforeSeq - fromSeq;
    try {
      const response = await this.host.invoke('dsh:readSessionEvents', {
        threadId: this.sessionId, fromSeq, limit,
      });
      if (!this.isPagingCurrent(generation, pagingEpoch)) return null;
      const parsed = parseDshSessionEventPageResponse(response);
      if (!parsed.ok) return null;
      if (parsed.window.entries.length === 0) {
        return parsed.window.hasMore ? null : { entries: [], hasMore: false };
      }
      const first = parsed.window.entries[0]?.event.seq;
      const last = parsed.window.entries.at(-1)?.event.seq;
      if (first === undefined || last === undefined || first >= beforeSeq || last + 1 !== beforeSeq) return null;
      return { entries: parsed.window.entries, hasMore: parsed.window.hasMore };
    } catch (error) {
      if (!this.disposed && generation === this.generation && pagingEpoch === this.pagingEpoch) {
        console.error(`[dsh-session] loadOlder failed for "${this.sessionId}"`, error);
      }
      return null;
    }
  }

  /** 隔离来自其他线程和非事件通知的载荷，损坏载荷会触发重新拉取。 */
  private onNotification(payload: unknown): void {
    let notification: DshSessionEventNotification | null;
    try {
      notification = parseDshSessionEventNotification(payload);
    } catch (error) {
      console.error(`[dsh-session] malformed event notification for "${this.sessionId}"`, error);
      this.requestBaseline();
      return;
    }
    if (notification === null || notification.threadId !== this.sessionId) return;
    if (this.refreshing) this.buffered.push(notification);
    else this.applyNotification(notification);
  }

  /** 将已校验通知应用到连续窗口；发现序号缺口时改读权威页。 */
  private applyNotification(notification: DshSessionEventNotification): void {
    if (notification.type === 'dsh_session_assistant_live_chunk') {
      this.append({ type: 'transient', event: notification.event });
      return;
    }
    if (notification.type === 'dsh_session_assistant_settlement') {
      this.applyAssistantSettlement(notification.attemptId, notification.entry);
      return;
    }
    const event = notification.event;
    const entries = this.snapshot.entries;
    const lastSeq = readLastDurableSeq(entries);
    if (hasDurableSeq(entries, event.seq)) return;
    if ((lastSeq === undefined && event.seq === 0) || (lastSeq !== undefined && event.seq === lastSeq + 1)) {
      this.append({ type: 'event', event });
    } else {
      this.requestBaseline();
    }
  }

  /** 仅在持久结算序号可连续衔接时原子移除瞬时行并插入终态。 */
  private applyAssistantSettlement(
    attemptId: string,
    entry: { readonly type: 'event'; readonly event: DshSessionEvent },
  ): void {
    const entries = this.snapshot.entries;
    const retained = entries.filter(candidate => candidate.type !== 'transient'
      || candidate.event.data.attemptId !== attemptId);
    const lastSeq = readLastDurableSeq(retained);
    const alreadyPresent = hasDurableSeq(retained, entry.event.seq);
    const contiguous = alreadyPresent
      || (lastSeq === undefined && entry.event.seq === 0)
      || (lastSeq !== undefined && entry.event.seq === lastSeq + 1);
    if (!contiguous) {
      this.requestBaseline();
      return;
    }
    const next = alreadyPresent ? retained : [...retained, entry];
    this.publish(next, this.snapshot.hasMore, { kind: 'settle-assistant', attemptId, entry });
  }

  /** 同步发布不可变快照，并隔离每一个监听者异常。 */
  private publish(
    entries: readonly DshSessionEventEntry[],
    hasMore: boolean,
    change: DshEventWindowChange,
  ): void {
    this.snapshot = { entries: [...entries], hasMore, revision: this.snapshot.revision + 1, change };
    notifySubscribers(this.listeners, '[dsh-session] event feed');
  }

  /** 发布不带持久条目的助手结算变化。 */
  private publishSettlement(attemptId: string, entry?: { readonly type: 'event'; readonly event: DshSessionEvent }): void {
    const entries = this.snapshot.entries.filter(candidate => candidate.type !== 'transient'
      || candidate.event.data.attemptId !== attemptId);
    if (entry !== undefined) {
      const index = entries.findIndex(candidate => candidate.event.seq > entry.event.seq);
      if (index < 0) entries.push(entry);
      else entries.splice(index, 0, entry);
    }
    this.publish(entries, this.snapshot.hasMore, {
      kind: 'settle-assistant', attemptId, ...entry === undefined ? {} : { entry },
    });
  }
}

/** 创建绑定指定 IDE 线程的事件源。 */
export function createDshIdeSessionEventSource(
  sessionId: string,
  host: DshIdeSessionEventHost,
): DshIdeSessionEventSource {
  return new DshIdeSessionEventSource(sessionId, host);
}
