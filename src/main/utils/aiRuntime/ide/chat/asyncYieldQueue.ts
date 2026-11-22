/**
 * 轮内产出队列（kind 化分派内核）：
 * 把轮内异步产出（后台任务结算结果等）按「种类」注册的分派器聚合成批量消息，
 * 在「流式进行中」折入当前轮、在「空闲」时兜底唤起后续轮。
 * 纯依赖注入设计（流式判定 / 两个注入出口 / 空闲调度器均由宿主提供），可直接单测。
 */

/** 消息结算钩子（确认投递）：批量消息进入会话后调用，令入队回执 resolve */
export const ASIDE_COMMIT: unique symbol = Symbol('asideCommit');

/** 消息结算钩子（丢弃投递）：批量消息未进入会话时调用，令入队回执 reject */
export const ASIDE_DISCARD: unique symbol = Symbol('asideDiscard');

/** 带结算钩子的批量消息（投递结果回溯给入队方） */
export interface AsideSettlement {
  [ASIDE_COMMIT]?: () => void;
  [ASIDE_DISCARD]?: (error: Error) => void;
}

/** 单个种类的分派器：陈旧判定 + 批量构建 + 是否跳过空闲兜底 */
export interface YieldDispatcher<P, M> {
  /** 逐条判定是否已失效（已消费 / 已被别的通路投递）；返回 true 则丢弃该条 */
  isStale?: (entry: P) => boolean;
  /** 由存活条目构建一条批量消息；返回 null 表示本次跳过不投递 */
  build: (survivors: P[]) => M | null;
  /** 该种类只经 drainLazy 消费，不触发空闲兜底（如必须由宿主显式取用的产出） */
  skipIdleFlush?: boolean;
}

/** 空闲兜底注入项（种类 + 批量消息） */
export interface IdleInjection<M> {
  kind: string;
  message: M;
}

/** 队列宿主注入接口 */
export interface YieldQueueOptions<M> {
  /** 是否处于流式进行中（决定入队时是否直接调度空闲兜底） */
  isStreaming: () => boolean;
  /** 流式注入出口：把批量消息折入当前轮（缺省视为不可用，落回空闲兜底） */
  injectStreaming?: (kind: string, message: M) => void;
  /** 空闲注入出口：线程空闲时兜底唤起后续轮 */
  injectIdle: (items: IdleInjection<M>[]) => Promise<void>;
  /** 空闲兜底调度器：宿主提供定时器，回调内在确认仍空闲后执行 flush */
  scheduleIdleFlush: (run: () => Promise<void>) => void;
}

/** 刷新模式：streaming=折入当前轮；idle=空闲兜底唤起后续轮 */
type YieldFlushMode = 'streaming' | 'idle';

/** 内部存储的分派器（擦除泛型后统一调度） */
interface StoredDispatcher {
  isStale?: (entry: unknown) => boolean;
  build: (survivors: unknown[]) => unknown;
  skipIdleFlush?: boolean;
}

/** 内部存储的队列条目（带可选回执） */
interface StoredEntry {
  value: unknown;
  resolve?: () => void;
  reject?: (error: Error) => void;
}

/** 构建完成的批量消息（消息本体 + 参与构建的条目） */
interface BuiltMessage {
  kind: string;
  message: unknown;
  entries: StoredEntry[];
}

/**
 * 轮内产出队列：入队 → （流式折入 / 空闲兜底）→ 结算回执。
 * 同一实例内可注册多个种类，各自由自己的分派器聚合与结算。
 */
export class YieldQueue<M> {
  /** 宿主注入选项 */
  private readonly options: YieldQueueOptions<M>;
  /** 种类 → 分派器 */
  private readonly dispatchers = new Map<string, StoredDispatcher>();
  /** 种类 → 待投递条目 */
  private readonly entries = new Map<string, StoredEntry[]>();
  /** 空闲兜底是否已挂起（防重复调度） */
  private idleFlushPending = false;

  constructor(options: YieldQueueOptions<M>) {
    this.options = options;
  }

  /**
   * 注册某一种类的分派器；返回反注册函数。
   * 反注册时该种类待投递条目一律拒绝（防宿主切换后条目静默滞留）。
   */
  register<P>(kind: string, dispatcher: YieldDispatcher<P, M>): () => void {
    const stored: StoredDispatcher = {
      ...(dispatcher.isStale
        ? { isStale: (entry: unknown) => dispatcher.isStale?.(entry as P) ?? false }
        : {}),
      build: (survivors) => dispatcher.build(survivors as P[]),
      ...(dispatcher.skipIdleFlush ? { skipIdleFlush: true } : {}),
    };
    this.dispatchers.set(kind, stored);
    return () => {
      if (this.dispatchers.get(kind) !== stored) {
        return;
      }
      this.dispatchers.delete(kind);
      this.rejectEntries(
        this.entries.get(kind) ?? [],
        new Error(`产出队列分派器已移除: ${kind}`),
      );
      this.entries.delete(kind);
    };
  }

  /** 入队一条产出（无回执） */
  enqueue<P>(kind: string, entry: P): void {
    this.enqueueInternal(kind, { value: entry });
  }

  /**
   * 入队一条产出并等待结算回执：
   * 批量消息进入会话（streaming 注入或 idle 兜底完成）时 resolve；
   * 条目被判失效 / 宿主反注册 / 种类未注册时 reject。
   */
  enqueueWithReceipt<P>(kind: string, entry: P): Promise<void> {
    let resolveReceipt: () => void = () => undefined;
    let rejectReceipt: (error: Error) => void = () => undefined;
    const receipt = new Promise<void>((resolve, reject) => {
      resolveReceipt = resolve;
      rejectReceipt = reject;
    });
    if (!this.enqueueInternal(kind, {
      value: entry,
      resolve: resolveReceipt,
      reject: rejectReceipt,
    })) {
      rejectReceipt(new Error(`产出队列未注册该种类，条目已忽略: ${kind}`));
    }
    return receipt;
  }

  /** 是否有待投递条目（不指定种类时判定全部） */
  has(kind?: string): boolean {
    if (kind !== undefined) {
      return (this.entries.get(kind)?.length ?? 0) > 0;
    }
    for (const list of this.entries.values()) {
      if (list.length > 0) {
        return true;
      }
    }
    return false;
  }

  /**
   * 不消费地判定某种类是否存在「可投递」条目：
   * 与 has 的区别是过滤掉分派器判定为陈旧的条目（抽干会直接丢弃它们）。
   */
  hasDeliverable(kind: string): boolean {
    const list = this.entries.get(kind);
    if (!list || list.length === 0) {
      return false;
    }
    const isStale = this.dispatchers.get(kind)?.isStale;
    if (!isStale) {
      return true;
    }
    return list.some((entry) => {
      try {
        return !isStale(entry.value);
      } catch {
        // 陈旧判定抛错的条目在抽干时会被拒绝，此处视为不可投递
        return false;
      }
    });
  }

  /** 为流式末尾入队的条目补排一次空闲兜底（宿主在轮次收尾时调用） */
  requestIdleFlush(): void {
    for (const [kind, dispatcher] of this.dispatchers) {
      if (!dispatcher.skipIdleFlush && this.has(kind)) {
        this.scheduleIdleFlush();
        return;
      }
    }
  }

  /**
   * 刷新：streaming 折入当前轮、idle 交宿主兜底唤起后续轮。
   * 逐种类抽干 → 构建批量消息 → 投递 → 结算回执（失败则拒绝回执）。
   */
  async flush(mode: YieldFlushMode): Promise<void> {
    if (mode === 'idle') {
      this.idleFlushPending = false;
    }
    const idleItems: BuiltMessage[] = [];
    for (const [kind, dispatcher] of this.dispatchers) {
      if (mode === 'idle' && dispatcher.skipIdleFlush) {
        continue;
      }
      const drained = this.drain(kind);
      if (drained.length === 0) {
        continue;
      }
      const built = this.build(kind, dispatcher, drained);
      if (!built) {
        continue;
      }
      if (mode === 'streaming') {
        try {
          if (!this.options.injectStreaming) {
            throw new Error('流式注入出口不可用');
          }
          this.options.injectStreaming(kind, built.message as M);
          this.resolveEntries(built.entries);
        } catch (error) {
          const dispatchError =
            error instanceof Error ? error : new Error(String(error));
          this.rejectEntries(built.entries, dispatchError);
        }
      } else {
        idleItems.push(built);
      }
    }
    if (mode === 'idle' && idleItems.length > 0) {
      for (const item of idleItems) {
        this.attachEntrySettlement(item);
      }
      try {
        await this.options.injectIdle(
          idleItems.map((item) => ({ kind: item.kind, message: item.message as M })),
        );
        for (const item of idleItems) {
          (item.message as AsideSettlement)[ASIDE_COMMIT]?.();
        }
      } catch (error) {
        const dispatchError =
          error instanceof Error ? error : new Error(String(error));
        for (const item of idleItems) {
          (item.message as AsideSettlement)[ASIDE_DISCARD]?.(dispatchError);
        }
      }
    }
  }

  /**
   * 快照并移除待投递条目，返回「每种一个惰性 thunk」：
   * thunk 在被调用时才执行陈旧过滤与批量构建（消费方在注入当刻决定是否仍值得投递）。
   * 供给宿主在轮内步边界 / 停止边界抽干使用。
   * @param onlyKind 仅抽干指定种类（缺省抽干全部已注册种类）
   */
  drainLazy(onlyKind?: string): Array<() => M | null> {
    const thunks: Array<() => M | null> = [];
    for (const [kind, dispatcher] of this.dispatchers) {
      if (onlyKind !== undefined && kind !== onlyKind) {
        continue;
      }
      const drained = this.drain(kind);
      if (drained.length === 0) {
        continue;
      }
      thunks.push(() => {
        const built = this.build(kind, dispatcher, drained);
        if (!built) {
          return null;
        }
        this.attachEntrySettlement(built);
        return built.message as M;
      });
    }
    return thunks;
  }

  /** 丢弃待投递条目：指定种类仅清该种类，否则清空全部 */
  clear(kind?: string): void {
    const error = new Error('产出队列条目在投递前被清空');
    if (kind !== undefined) {
      this.rejectEntries(this.entries.get(kind) ?? [], error);
      this.entries.delete(kind);
      return;
    }
    for (const list of this.entries.values()) {
      this.rejectEntries(list, error);
    }
    this.entries.clear();
    this.idleFlushPending = false;
  }

  /** 取消已挂起的空闲兜底标记（宿主任务被取消而未执行回调时释放闩锁） */
  cancelIdleFlushScheduling(): void {
    this.idleFlushPending = false;
  }

  /** 入队实现：种类未注册时返回 false */
  private enqueueInternal(kind: string, entry: StoredEntry): boolean {
    const dispatcher = this.dispatchers.get(kind);
    if (!dispatcher) {
      return false;
    }
    let list = this.entries.get(kind);
    if (!list) {
      list = [];
      this.entries.set(kind, list);
    }
    list.push(entry);
    if (!this.options.isStreaming() && !dispatcher.skipIdleFlush) {
      this.scheduleIdleFlush();
    }
    return true;
  }

  /** 调度空闲兜底（已挂起则跳过；回调内二次确认仍空闲才刷新） */
  private scheduleIdleFlush(): void {
    if (this.idleFlushPending) {
      return;
    }
    this.idleFlushPending = true;
    try {
      this.options.scheduleIdleFlush(async () => {
        this.idleFlushPending = false;
        if (this.options.isStreaming()) {
          return;
        }
        await this.flush('idle');
      });
    } catch {
      this.idleFlushPending = false;
    }
  }

  /** 抽干某一种类的全部条目（原子取出） */
  private drain(kind: string): StoredEntry[] {
    const list = this.entries.get(kind);
    if (!list || list.length === 0) {
      return [];
    }
    this.entries.delete(kind);
    return list;
  }

  /** 过滤陈旧条目并构建批量消息（失败/跳过时拒绝对应回执） */
  private build(
    kind: string,
    dispatcher: StoredDispatcher,
    drained: StoredEntry[],
  ): BuiltMessage | null {
    const survivors: StoredEntry[] = [];
    for (const entry of drained) {
      if (dispatcher.isStale) {
        let stale: boolean;
        try {
          stale = dispatcher.isStale(entry.value);
        } catch (error) {
          const staleError =
            error instanceof Error ? error : new Error(String(error));
          entry.reject?.(staleError);
          continue;
        }
        if (stale) {
          entry.reject?.(new Error(`产出队列条目已失效: ${kind}`));
          continue;
        }
      }
      survivors.push(entry);
    }
    if (survivors.length === 0) {
      return null;
    }
    try {
      const message = dispatcher.build(survivors.map((entry) => entry.value));
      if (!message) {
        this.rejectEntries(
          survivors,
          new Error(`产出队列分派器跳过该批次: ${kind}`),
        );
        return null;
      }
      return { kind, message, entries: survivors };
    } catch (error) {
      const buildError =
        error instanceof Error ? error : new Error(String(error));
      this.rejectEntries(survivors, buildError);
      return null;
    }
  }

  /** 在批量消息上挂结算钩子（确认 / 丢弃各只生效一次） */
  private attachEntrySettlement(built: BuiltMessage): void {
    let settled = false;
    const message = built.message as AsideSettlement;
    Object.defineProperties(message, {
      [ASIDE_COMMIT]: {
        configurable: true,
        value: () => {
          if (settled) {
            return;
          }
          settled = true;
          this.resolveEntries(built.entries);
        },
      },
      [ASIDE_DISCARD]: {
        configurable: true,
        value: (error: Error) => {
          if (settled) {
            return;
          }
          settled = true;
          this.rejectEntries(built.entries, error);
        },
      },
    });
  }

  /** 批量确认回执 */
  private resolveEntries(entries: StoredEntry[]): void {
    for (const entry of entries) {
      entry.resolve?.();
    }
  }

  /** 批量拒绝回执 */
  private rejectEntries(entries: StoredEntry[], error: Error): void {
    for (const entry of entries) {
      entry.reject?.(error);
    }
  }
}
