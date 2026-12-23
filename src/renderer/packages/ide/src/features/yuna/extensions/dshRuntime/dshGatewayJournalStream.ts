/**
 * dshGatewayJournalStream — gateway 客户端日志流状态机（渲染层宿主等价实现）。
 *
 * 负责快照开场、按序活尾追加、分页 prepend、断线修复与物理代际替换；游标代数由 domain 选项提供。
 */
import { DshRemoteError } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshRemoteError';
import { DshRemoteStreamCarrierError } from './dshGatewayClient';

/** 宿主侧流协议违规（gateway/internal） */
function protocolViolation(message: string): DshRemoteError {
  return new DshRemoteError('gateway/internal', message, {});
}

/** 若信号已取消则抛出原因（兼容缺少 throwIfAborted 的运行环境） */
function throwIfAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  /** 取消原因 */
  const reason = (signal as { reason?: unknown }).reason;
  if (reason instanceof Error) throw reason;
  throw new DshRemoteError('gateway/cancelled', 'operation aborted');
}

/** 流帧：开场快照、持久条目或无游标通知 */
export type DshRemoteJournalFrame<Entry, Cursor, Page, Notification = never> =
  | { readonly type: 'opened'; readonly cursor: Cursor; readonly page: Page }
  | { readonly type: 'entry'; readonly entry: Entry }
  | ([Notification] extends [never]
    ? never
    : { readonly type: 'notification'; readonly notification: Notification });

/** 一次日志窗口更新或无游标通知 */
export type DshRemoteJournalChange<Page, Entry, Notification = never> =
  | { readonly type: 'replace'; readonly page: Page; readonly entries: readonly Entry[]; readonly hasMore: boolean }
  | { readonly type: 'prepend'; readonly page: Page; readonly entries: readonly Entry[]; readonly hasMore: boolean }
  | { readonly type: 'append'; readonly entry: Entry }
  | ([Notification] extends [never]
    ? never
    : { readonly type: 'notification'; readonly notification: Notification });

/** 携带物理代际的流帧 */
export interface DshJournalStreamItem<Item> {
  /** 单调递增的物理代际号 */
  readonly generation: number;
  /** 解码后的流值 */
  readonly value: Item;
  /** 该代际的取消信号 */
  readonly signal: AbortSignal;
  /** 接受该代际的开场基准或游标 */
  accept(): void;
}

/** 日志流内部使用的帧类型 */
type JournalStreamItem<Page, Entry, Cursor, Notification> = DshJournalStreamItem<
  DshRemoteJournalFrame<Entry, Cursor, Page, Notification>
>;

/** 创建可重连流的 gateway 能力 */
export interface DshRemoteStreamFactory {
  /**
   * 创建一个独立的可取消逻辑流
   *
   * @param options 域提供的开场器与代际结束分类
   * @returns 单消费者可重连流
   */
  $stream<Item>(options: DshRemoteStreamOptions<Item>): DshRemoteStreamLike<Item>;
}

/** 可重连流的最小消费面 */
export interface DshRemoteStreamLike<Item> extends AsyncIterable<DshJournalStreamItem<Item>> {
  /** 取消生命周期信号 */
  readonly signal: AbortSignal;
  /** 打断当前代际并请求替换 */
  restart(): void;
  /** 永久停止并等待静止 */
  dispose(): Promise<void>;
}

/** 可重连流的构造选项 */
export interface DshRemoteStreamOptions<Item> {
  /** 诊断流名 */
  readonly name: string;
  /** 打开一个物理代际 */
  readonly open: (signal: AbortSignal) => AsyncIterable<Item>;
  /** 分类一次正常代际结束 */
  readonly ended: (accepted: boolean) => Error;
  /** 观察可重试载体丢失 */
  readonly carrierFailed?: (error: Error) => void;
}

/** 日志流选项：游标代数与域发布出口 */
export interface DshRemoteJournalStreamOptions<Page, Entry, Cursor, Notification = never> {
  /** 诊断流名 */
  readonly name: string;
  /** 空日志的游标 */
  readonly emptyCursor: Cursor;
  /** 读取一页承载的有序条目 */
  readonly entries: (page: Page) => readonly Entry[];
  /** 读取是否存在更早的页 */
  readonly hasMore: (page: Page) => boolean;
  /** 读取条目的首个持久游标（含） */
  readonly first: (entry: Entry) => Cursor;
  /** 读取条目的末尾持久游标（含） */
  readonly last: (entry: Entry) => Cursor;
  /** 比较两个游标 */
  readonly compare: (left: Cursor, right: Cursor) => number;
  /** 判断右侧游标是否紧跟左侧游标 */
  readonly follows: (left: Cursor, right: Cursor) => boolean;
  /** 发布完整的日志窗口变更或无游标通知 */
  readonly publish: (change: DshRemoteJournalChange<Page, Entry, Notification>) => void;
  /** 观察可重试载体丢失（重连前） */
  readonly carrierFailed?: (error: Error) => void;
  /** 开场后发布终局失败 */
  readonly failed: (error: unknown) => void;
}

/**
 * 负责快照开场、有序活尾投递、分页与修复的日志流
 *
 * 域在重连期间保留已发布的窗口；只有开场页到达代际游标后才发布替换。
 * 通知不改变游标，并排在进行中的缺口修复之后。
 */
export abstract class DshRemoteJournalStream<
  Page, Entry, Cursor, PageRequest = void, Notification = never,
> {
  /** 底层可重连流 */
  private readonly stream: DshRemoteStreamLike<
    DshRemoteJournalFrame<Entry, Cursor, Page, Notification>
  >;
  /** 开场窗口请求（供后续修复复用） */
  private initialRequest!: PageRequest;
  /** 已恢复游标 */
  private resumeCursor: Cursor | undefined;
  /** 是否已设置恢复游标 */
  private hasResumeCursor = false;
  /** 当前代际号 */
  private generation = 0;
  /** 首个已发布游标 */
  private firstCursor: Cursor | undefined;
  /** 末尾已发布游标 */
  private lastCursor: Cursor | undefined;
  /** 是否已启动 */
  private started = false;
  /** 是否已开场 */
  private opened = false;
  /** 是否已释放 */
  private disposed = false;
  /** 背景消费循环 Promise */
  private done: Promise<void> | undefined;
  /** 关闭 Promise */
  private closing: Promise<void> | undefined;
  /** 在途的下一次读取结果 */
  private pendingNext: Promise<IteratorResult<JournalStreamItem<Page, Entry, Cursor, Notification>>> | undefined;

  /**
   * @param remote 创建可重连物理代际流的 gateway 工厂
   * @param options 游标代数与域发布出口
   */
  protected constructor(
    remote: DshRemoteStreamFactory,
    private readonly options: DshRemoteJournalStreamOptions<Page, Entry, Cursor, Notification>,
  ) {
    this.stream = remote.$stream<DshRemoteJournalFrame<Entry, Cursor, Page, Notification>>({
      name: options.name,
      open: (signal) => this.follow(this.initialRequest, signal),
      ended: (accepted) => accepted
        ? new DshRemoteStreamCarrierError(`${options.name} ended without a terminal result`)
        : protocolViolation(
          `${this.hasResumeCursor ? 'resumed ' : ''}${options.name} ended before its opening cursor`,
        ),
      ...(options.carrierFailed === undefined ? {} : { carrierFailed: options.carrierFailed }),
    });
  }

  /**
   * 以完整当前快照打开一个物理日志代际
   *
   * @param request 开场窗口请求（供后续修复保留）
   * @param signal 物理代际的取消生命周期
   * @returns 开场游标后接活尾条目
   */
  protected abstract follow(
    request: PageRequest,
    signal: AbortSignal,
  ): AsyncIterable<DshRemoteJournalFrame<Entry, Cursor, Page, Notification>>;

  /**
   * 经 domain 数据源读取一页日志
   *
   * @param request domain 分页请求
   * @param through 固定数据源读取的闭区间游标
   * @param signal 与逻辑流共享的取消生命周期
   * @returns 请求的页（尾部等于 through）
   */
  protected abstract readPage(request: PageRequest, through: Cursor, signal: AbortSignal): Promise<Page>;

  /**
   * 由初始页请求派生无界尾部请求
   *
   * @param initial 开场窗口请求
   * @returns 适用于重连与缺口修复的请求
   */
  protected abstract repairRequest(initial: PageRequest): PageRequest;

  /** 与 follow 和分页调用共享的取消生命周期 */
  get signal(): AbortSignal {
    return this.stream.signal;
  }

  /**
   * 建立跟随并发布开场帧携带的快照窗口
   *
   * @param request 初始尾部页请求
   * @returns 首个完整窗口发布之后
   */
  async open(request: PageRequest): Promise<void> {
    if (this.started) throw new Error(`${this.options.name} already opened`);
    this.started = true;
    this.initialRequest = request;
    const iterator = this.stream[Symbol.asyncIterator]();
    try {
      const first = await this.takeNext(iterator);
      if (first.done) throw protocolViolation(`${this.options.name} ended before its opening cursor`);
      this.replaceGeneration(first.value, false);
      this.opened = true;
      this.done = this.consume(iterator);
    } catch (error) {
      await this.stream.dispose();
      throw error;
    }
  }

  /**
   * 成功开场后读取并 prepend 更早的一页
   *
   * @param request 绑定本流地址的 domain 分页请求
   * @returns 页面应用或判定不连续之后
   */
  async prepend(request: PageRequest): Promise<void> {
    if (!this.opened || this.disposed) throw new Error(`${this.options.name} is not open`);
    const page = await this.readPage(request, this.currentCursor(), this.stream.signal);
    throwIfAborted(this.stream.signal);
    const entries = this.options.entries(page);
    this.assertPage(entries);
    const before = this.firstCursor;
    const accepted = before === undefined
      ? [...entries]
      : entries.filter((entry) => this.options.compare(this.options.first(entry), before) < 0);
    const tail = accepted.at(-1);
    if (tail !== undefined && before !== undefined && !this.options.follows(this.options.last(tail), before)) {
      this.options.publish({ type: 'prepend', page, entries: [], hasMore: false });
      throw protocolViolation(`${this.options.name} history page is discontinuous`);
    }
    const first = accepted[0];
    if (first !== undefined) this.firstCursor = this.options.first(first);
    this.options.publish({
      type: 'prepend',
      page,
      entries: accepted,
      hasMore: this.options.hasMore(page),
    });
  }

  /**
   * 记录域不再发布 cursor 之前的条目（后续页可能再次返回它们）
   *
   * @param cursor 开场已发布窗口仍持有的首个条目的游标
   */
  protected releaseBefore(cursor: Cursor): void {
    this.firstCursor = cursor;
  }

  /** 替换活动物理代际（保留已发布窗口） */
  restart(): void {
    this.stream.restart();
  }

  /**
   * 永久停止跟随、分页请求与背景消费
   *
   * @returns 不再有流工作或发布回调可运行时
   */
  dispose(): Promise<void> {
    if (this.closing !== undefined) return this.closing;
    this.disposed = true;
    const done = this.done;
    const closing = (async () => {
      await this.stream.dispose();
      await done;
    })();
    this.closing = closing;
    return closing;
  }

  /** 背景消费各代际帧：拒绝开场后再次出现开场、通知直发、条目按序接受 */
  private async consume(
    iterator: AsyncIterator<JournalStreamItem<Page, Entry, Cursor, Notification>>,
  ): Promise<void> {
    try {
      for (;;) {
        const next = await this.takeNext(iterator);
        if (next.done) return;
        const item = next.value;
        if (item.generation !== this.generation) {
          this.replaceGeneration(item, true);
          continue;
        }
        if (item.value.type === 'opened') {
          throw protocolViolation(`${this.options.name} emitted more than one opening cursor`);
        }
        if (item.value.type === 'notification') {
          this.publishNotification(item.value.notification);
          continue;
        }
        await this.acceptEntry(item.value.entry, item, iterator);
      }
    } catch (error) {
      if (!this.disposed) this.options.failed(error);
    }
  }

  /** 按开场帧替换当前代际的窗口 */
  private replaceGeneration(
    initial: JournalStreamItem<Page, Entry, Cursor, Notification>,
    resumed: boolean,
  ): void {
    const opening = this.opening(initial, resumed);
    this.replaceFromOpening(opening.page, opening.cursor);
  }

  /** 校验并接受一代际的开场帧 */
  private opening(
    item: JournalStreamItem<Page, Entry, Cursor, Notification>,
    resumed: boolean,
  ): { readonly cursor: Cursor; readonly page: Page } {
    if (item.value.type !== 'opened') {
      throw protocolViolation(`${resumed ? 'resumed ' : ''}${this.options.name} emitted an entry before its opening cursor`);
    }
    const cursor = item.value.cursor;
    if (resumed && this.lastCursor !== undefined && this.options.compare(cursor, this.lastCursor) < 0) {
      throw protocolViolation(`${this.options.name} resumed at a cursor behind the last applied entry`);
    }
    this.generation = item.generation;
    item.accept();
    return { cursor, page: item.value.page };
  }

  /** 发布代际的开场页（不再发起第二次远程调用） */
  private replaceFromOpening(page: Page, cursor: Cursor): void {
    this.assertPageThrough(page, cursor);
    const entries = [...this.options.entries(page)];
    this.assertPage(entries);
    const first = entries[0];
    this.firstCursor = first === undefined ? undefined : this.options.first(first);
    this.lastCursor = cursor;
    this.setResumeCursor(cursor);
    this.options.publish({ type: 'replace', page, entries, hasMore: this.options.hasMore(page) });
  }

  /** 接受一个活尾条目：按序追加，重叠则报错，缺口则修复 */
  private async acceptEntry(
    entry: Entry,
    item: JournalStreamItem<Page, Entry, Cursor, Notification>,
    iterator: AsyncIterator<JournalStreamItem<Page, Entry, Cursor, Notification>>,
  ): Promise<void> {
    const { first, last: cursor } = this.entryRange(entry);
    const last = this.lastCursor as Cursor;
    if (this.options.compare(cursor, last) <= 0) return;
    if (this.options.compare(first, last) <= 0) {
      throw protocolViolation(`${this.options.name} emitted a partially overlapping entry`);
    }
    if (!this.options.follows(last, first)) {
      const request = this.repairPageRequest();
      const superseded = await this.replaceThrough(request, cursor, item.generation, item.signal, iterator, [entry], []);
      if (superseded !== undefined) this.replaceGeneration(superseded, true);
      return;
    }
    if (this.firstCursor === undefined) this.firstCursor = first;
    this.lastCursor = cursor;
    this.setResumeCursor(cursor);
    this.options.publish({ type: 'append', entry });
  }

  /** 读取替换页并发布（合并排队条目与通知），遇到新代际时返回该帧 */
  private async replaceThrough(
    request: PageRequest,
    requiredCursor: Cursor,
    generation: number,
    signal: AbortSignal,
    iterator: AsyncIterator<JournalStreamItem<Page, Entry, Cursor, Notification>>,
    queued: Entry[],
    notifications: Notification[],
  ): Promise<JournalStreamItem<Page, Entry, Cursor, Notification> | undefined> {
    let read = await this.readPageWhileFollowing(request, requiredCursor, generation, signal, iterator, queued, notifications);
    if (read.type === 'superseded') return read.item;
    let page = read.page;
    this.assertPageThrough(page, requiredCursor);
    let entries = this.mergeReplacement(page, queued);
    let target = this.maxCursor(requiredCursor, queued);
    if (entries === undefined || this.options.compare(this.tailCursor(entries), target) < 0) {
      read = await this.readPageWhileFollowing(this.repairPageRequest(), target, generation, signal, iterator, queued, notifications);
      if (read.type === 'superseded') return read.item;
      page = read.page;
      this.assertPageThrough(page, target);
      entries = this.mergeReplacement(page, queued);
      target = this.maxCursor(requiredCursor, queued);
    }
    if (entries === undefined || this.options.compare(this.tailCursor(entries), target) < 0) {
      throw protocolViolation(`${this.options.name} page did not reach its opening cursor`);
    }
    const first = entries[0];
    this.firstCursor = first === undefined ? undefined : this.options.first(first);
    this.lastCursor = this.tailCursor(entries);
    this.setResumeCursor(this.lastCursor);
    this.options.publish({ type: 'replace', page, entries, hasMore: this.options.hasMore(page) });
    for (const notification of notifications) this.publishNotification(notification);
    return undefined;
  }

  /** 在读取分页的同时继续消费流：页面到达即返回，否则缓存条目与通知 */
  private async readPageWhileFollowing(
    request: PageRequest,
    through: Cursor,
    generation: number,
    signal: AbortSignal,
    iterator: AsyncIterator<JournalStreamItem<Page, Entry, Cursor, Notification>>,
    queued: Entry[],
    notifications: Notification[],
  ): Promise<
    | { readonly type: 'page'; readonly page: Page }
    | { readonly type: 'superseded'; readonly item: JournalStreamItem<Page, Entry, Cursor, Notification> }
  > {
    const page = this.readPage(request, through, signal).then(
      (value) => ({ type: 'page' as const, value }),
      (error: unknown) => ({ type: 'page-error' as const, error }),
    );
    for (;;) {
      const pending = this.nextResult(iterator);
      const next = pending.then(
        (value) => ({ type: 'next' as const, value }),
        (error: unknown) => ({ type: 'next-error' as const, error }),
      );
      const result = await Promise.race([page, next]);
      if (result.type === 'page') {
        throwIfAborted(signal);
        return { type: 'page', page: result.value };
      }
      if (result.type === 'page-error') {
        if (!signal.aborted || this.stream.signal.aborted) throw result.error;
        return this.awaitReplacementGeneration(generation, iterator, pending);
      }
      this.releaseNext();
      if (result.type === 'next-error') throw result.error;
      if (result.value.done) {
        throwIfAborted(signal);
        throw protocolViolation(`${this.options.name} ended while reading its replacement page`);
      }
      const item = result.value.value;
      if (item.generation !== generation) return { type: 'superseded', item };
      if (item.value.type === 'opened') {
        throw protocolViolation(`${this.options.name} emitted more than one opening cursor`);
      }
      if (item.value.type === 'notification') {
        notifications.push(item.value.notification);
        continue;
      }
      queued.push(item.value.entry);
    }
  }

  /** 等待替换代际的开场帧（丢弃旧代际的剩余帧） */
  private async awaitReplacementGeneration(
    generation: number,
    iterator: AsyncIterator<JournalStreamItem<Page, Entry, Cursor, Notification>>,
    initial: Promise<IteratorResult<JournalStreamItem<Page, Entry, Cursor, Notification>>>,
  ): Promise<{ readonly type: 'superseded'; readonly item: JournalStreamItem<Page, Entry, Cursor, Notification> }> {
    let pending = initial;
    for (;;) {
      let next: IteratorResult<JournalStreamItem<Page, Entry, Cursor, Notification>>;
      try {
        next = await pending;
      } finally {
        this.releaseNext();
      }
      if (next.done) {
        throwIfAborted(this.stream.signal);
        throw protocolViolation(`${this.options.name} ended while replacing an aborted page generation`);
      }
      const item = next.value;
      if (item.generation !== generation) return { type: 'superseded', item };
      if (item.value.type === 'opened') {
        throw protocolViolation(`${this.options.name} emitted more than one opening cursor`);
      }
      pending = this.nextResult(iterator);
    }
  }

  /** 把排队条目合并进替换页（返回 undefined 表示存在缺口，需要再次读取） */
  private mergeReplacement(page: Page, queued: readonly Entry[]): Entry[] | undefined {
    const entries = [...this.options.entries(page)];
    this.assertPage(entries);
    for (const entry of queued) this.entryRange(entry);
    const sorted = [...queued].sort((left, right) =>
      this.options.compare(this.options.first(left), this.options.first(right)));
    let tail = this.tailCursor(entries);
    for (const entry of sorted) {
      const first = this.options.first(entry);
      const last = this.options.last(entry);
      if (this.options.compare(last, tail) <= 0) continue;
      if (this.options.compare(first, tail) <= 0) {
        throw protocolViolation(`${this.options.name} replacement contains a partially overlapping entry`);
      }
      if (!this.options.follows(tail, first)) return undefined;
      entries.push(entry);
      tail = last;
    }
    return entries;
  }

  /** 取游标与条目末尾游标的较大值 */
  private maxCursor(cursor: Cursor, entries: readonly Entry[]): Cursor {
    let result = cursor;
    for (const entry of entries) {
      const candidate = this.options.last(entry);
      if (this.options.compare(candidate, result) > 0) result = candidate;
    }
    return result;
  }

  /** 读取并缓存下一次迭代结果 */
  private nextResult(
    iterator: AsyncIterator<JournalStreamItem<Page, Entry, Cursor, Notification>>,
  ): Promise<IteratorResult<JournalStreamItem<Page, Entry, Cursor, Notification>>> {
    this.pendingNext ??= iterator.next();
    return this.pendingNext;
  }

  /** 取走下一次迭代结果并清理缓存 */
  private async takeNext(
    iterator: AsyncIterator<JournalStreamItem<Page, Entry, Cursor, Notification>>,
  ): Promise<IteratorResult<JournalStreamItem<Page, Entry, Cursor, Notification>>> {
    const pending = this.nextResult(iterator);
    try {
      return await pending;
    } finally {
      this.releaseNext();
    }
  }

  /** 释放缓存的迭代结果 */
  private releaseNext(): void {
    this.pendingNext = undefined;
  }

  /** 发布无游标通知 */
  private publishNotification(notification: Notification): void {
    this.options.publish({ type: 'notification', notification } as DshRemoteJournalChange<Page, Entry, Notification>);
  }

  /** 以初始请求派生修复请求 */
  private repairPageRequest(): PageRequest {
    return this.repairRequest(this.initialRequest);
  }

  /** 记录恢复游标 */
  private setResumeCursor(cursor: Cursor): void {
    this.resumeCursor = cursor;
    this.hasResumeCursor = true;
  }

  /** 当前恢复游标 */
  private currentCursor(): Cursor {
    return this.resumeCursor as Cursor;
  }

  /** 页的尾游标（空页取 emptyCursor） */
  private tailCursor(entries: readonly Entry[]): Cursor {
    const tail = entries.at(-1);
    return tail === undefined ? this.options.emptyCursor : this.options.last(tail);
  }

  /** 断言页内条目连续有序 */
  private assertPage(entries: readonly Entry[]): void {
    const iterator = entries[Symbol.iterator]();
    const first = iterator.next();
    if (first.done) return;
    let previousRange = this.entryRange(first.value);
    for (const entry of iterator) {
      const range = this.entryRange(entry);
      if (!this.options.follows(previousRange.last, range.first)) {
        throw protocolViolation(`${this.options.name} page contains discontinuous entries`);
      }
      previousRange = range;
    }
  }

  /** 读取条目的游标区间并校验有序 */
  private entryRange(entry: Entry): { readonly first: Cursor; readonly last: Cursor } {
    const first = this.options.first(entry);
    const last = this.options.last(entry);
    if (this.options.compare(first, last) > 0) {
      throw protocolViolation(`${this.options.name} entry has an inverted cursor range`);
    }
    return { first, last };
  }

  /** 断言页尾游标等于请求游标 */
  private assertPageThrough(page: Page, through: Cursor): void {
    const tail = this.tailCursor(this.options.entries(page));
    if (this.options.compare(tail, through) !== 0) {
      throw protocolViolation(`${this.options.name} page did not end at its requested cursor`);
    }
  }
}
