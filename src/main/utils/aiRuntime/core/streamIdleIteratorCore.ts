/**
 * streamIdleIteratorCore — 流双看门狗 + 语义进度 + 本地工作滑移。
 *
 * 两个看门狗：首事件（time-to-first-event）与一般空闲（inter-event gap）。
 * 语义进度谓词 isProgressItem：keepalive / 合成 start 之类非进度项仍会 yield，
 * 但不重置空闲截止（否则 provider 心跳可无限续命一个已卡死的工具调用）。
 * 本地工作滑移 localWork：消费者侧的本地工具桥尚在跑时，过期的截止向后滑一整个
 * 预算，而不是中止——静默属于我方而非 provider。终态宽限见 streamTerminalGraceCore。
 */

/** 首事件预算缺省下限（ms）：首 token 合法地慢于后续事件间隔，预算不短于空闲预算 */
export const DEFAULT_FIRST_EVENT_TIMEOUT_MS = 300_000;

/** 消费者侧本地工作源 */
export interface LocalWorkSource {
  // info 是否有未结算的本地工作
  hasPendingLocalWork: boolean;
  // info 最近一次本地工作结算时间戳（epoch ms，0 表示无）
  localWorkSettledAt: number;
}

/** 空闲看门狗迭代器选项 */
export interface IdleTimeoutIteratorOptions<TItem> {
  // info 一般空闲超时（ms；≤0 / undefined 关闭）
  idleTimeoutMs?: number;
  // info 首事件超时（ms；缺省沿用 idleTimeoutMs）
  firstItemTimeoutMs?: number;
  // info 空闲超时错误消息
  errorMessage: string;
  // info 首事件超时错误消息（缺省沿用 errorMessage）
  firstItemErrorMessage?: string;
  // info 语义进度谓词（非进度项不重置空闲截止）
  isProgressItem?: (item: TItem) => boolean;
  // info 本地工作源
  localWork?: LocalWorkSource;
  // info 取消信号
  abortSignal?: AbortSignal;
  // info 停滞信号：触发时按流停滞（可重试）收口，而非调用方中止
  stallSignal?: AbortSignal;
  // info 停滞收口的错误消息（缺省沿用 errorMessage）
  stallErrorMessage?: string;
  // info 空闲超时回调
  onIdle?: () => void;
  // info 首事件超时回调
  onFirstItemTimeout?: () => void;
}

// info 解析首事件预算：显式值优先（0 关闭）；缺省取 300s 下限与空闲预算的较大值；空闲关闭时同步关闭
export function resolveFirstEventTimeoutMs(
  explicit: number | undefined,
  idleTimeoutMs: number | undefined,
): number {
  if (explicit !== undefined) {
    return explicit;
  }
  if (idleTimeoutMs === undefined || idleTimeoutMs <= 0) {
    return 0;
  }
  return Math.max(DEFAULT_FIRST_EVENT_TIMEOUT_MS, idleTimeoutMs);
}

/** 流停滞错误（超时中止） */
export class StreamStallError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StreamStallError';
  }
}

/** 竞态结果标签 */
type RaceOutcome<TItem> =
  | { kind: 'next'; result: IteratorResult<TItem> }
  | { kind: 'error'; error: unknown }
  | { kind: 'timeout' }
  | { kind: 'abort' }
  | { kind: 'stall' };

// info 手动 deferred（避免依赖 Promise.withResolvers）
export function deferred<TValue>(): { promise: Promise<TValue>; resolve: (value: TValue) => void } {
  let resolve!: (value: TValue) => void;
  const promise = new Promise<TValue>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

// info 包一层 next 结果标签（异常转 error 标签，避免未处理拒绝）
function withRacy<TItem>(promise: Promise<IteratorResult<TItem>>): Promise<RaceOutcome<TItem>> {
  return promise.then(
    (result) => ({ kind: 'next' as const, result }),
    (error) => ({ kind: 'error' as const, error }),
  );
}

// info 由中止信号派生错误（reason 为 Error 时透传）
export function abortReason(signal: AbortSignal): Error {
  const reason = signal.reason;
  if (reason instanceof Error) return reason;
  if (typeof reason === 'string') return new Error(reason);
  return new DOMException('Aborted', 'AbortError');
}

/**
 * 带双看门狗从异步可迭代对象逐个产出项。
 * 首项可用更短超时，能在任何用户可见内容流出前中止并重试卡住的请求。
 */
export async function* iterateWithIdleTimeout<TItem>(
  iterable: AsyncIterable<TItem>,
  options: IdleTimeoutIteratorOptions<TItem>,
): AsyncGenerator<TItem> {
  const iterator = iterable[Symbol.asyncIterator]();
  const idleMs = options.idleTimeoutMs;
  // info 首事件预算缺省取 300s 下限与空闲预算的较大值：从未产出任何 chunk 的流按首事件预算判决而非等满空闲
  const firstMs = options.firstItemTimeoutMs ?? resolveFirstEventTimeoutMs(undefined, idleMs);
  const abortSignal = options.abortSignal;
  // info 停滞信号与错误消息：触发时按可重试的流停滞收口，区别于调用方中止
  const stallSignal = options.stallSignal;
  const stallMessage = options.stallErrorMessage ?? options.errorMessage;
  let firstItemDeadline = firstMs !== undefined && firstMs > 0 ? Date.now() + firstMs : undefined;
  let lastProgressAt = Date.now();
  let awaitingFirst = true;
  let closed = false;
  let pendingNext: Promise<RaceOutcome<TItem>> | undefined;

  const hasLocalWork = (): boolean => options.localWork?.hasPendingLocalWork ?? false;
  const settledAt = (): number => options.localWork?.localWorkSettledAt ?? 0;
  const slideFirst = (): void => {
    if (firstMs !== undefined && firstMs > 0) firstItemDeadline = Date.now() + firstMs;
  };
  const isProgress = (item: TItem): boolean => {
    if (!options.isProgressItem) return true;
    try {
      return options.isProgressItem(item);
    } catch {
      return true;
    }
  };
  const close = (): void => {
    if (closed) return;
    closed = true;
    void iterator.return?.();
  };

  if (abortSignal?.aborted) {
    close();
    throw abortReason(abortSignal);
  }
  if (stallSignal?.aborted) {
    close();
    throw new StreamStallError(stallMessage);
  }

  try {
    while (true) {
      if (abortSignal?.aborted) {
        close();
        throw abortReason(abortSignal);
      }
      if (stallSignal?.aborted) {
        close();
        throw new StreamStallError(stallMessage);
      }
      // info provider 侧截止（本地工作未结算时向后滑一整个预算）
      let remainingMs: number | undefined;
      for (;;) {
        if (awaitingFirst) {
          remainingMs = firstItemDeadline === undefined ? undefined : firstItemDeadline - Date.now();
        } else if (idleMs !== undefined && idleMs > 0) {
          remainingMs = Math.max(lastProgressAt, settledAt()) + idleMs - Date.now();
        } else {
          remainingMs = undefined;
        }
        if (remainingMs === undefined || remainingMs > 0 || !hasLocalWork()) break;
        if (awaitingFirst) slideFirst();
        else lastProgressAt = Date.now();
      }
      if (remainingMs !== undefined && remainingMs <= 0) {
        if (awaitingFirst) options.onFirstItemTimeout?.();
        else options.onIdle?.();
        close();
        throw new StreamStallError(
          awaitingFirst ? (options.firstItemErrorMessage ?? options.errorMessage) : options.errorMessage,
        );
      }

      pendingNext ??= withRacy(iterator.next());
      const racers: Promise<RaceOutcome<TItem>>[] = [pendingNext];
      let timerId: ReturnType<typeof setTimeout> | undefined;
      if (remainingMs !== undefined && remainingMs > 0) {
        const timeout = deferred<RaceOutcome<TItem>>();
        timerId = setTimeout(() => timeout.resolve({ kind: 'timeout' }), remainingMs);
        timerId.unref?.();
        racers.push(timeout.promise);
      }
      const abortDeferred = deferred<RaceOutcome<TItem>>();
      const onAbort = (): void => abortDeferred.resolve({ kind: 'abort' });
      if (abortSignal) {
        abortSignal.addEventListener('abort', onAbort, { once: true });
        racers.push(abortDeferred.promise);
      }
      const stallDeferred = deferred<RaceOutcome<TItem>>();
      const onStall = (): void => stallDeferred.resolve({ kind: 'stall' });
      if (stallSignal) {
        stallSignal.addEventListener('abort', onStall, { once: true });
        racers.push(stallDeferred.promise);
      }

      let outcome: RaceOutcome<TItem>;
      try {
        outcome = await Promise.race(racers);
      } finally {
        if (timerId !== undefined) clearTimeout(timerId);
        if (abortSignal) abortSignal.removeEventListener('abort', onAbort);
        if (stallSignal) stallSignal.removeEventListener('abort', onStall);
      }

      if (outcome.kind === 'next' || outcome.kind === 'error') pendingNext = undefined;
      if (outcome.kind === 'abort') {
        close();
        throw abortReason(abortSignal ?? new AbortController().signal);
      }
      if (outcome.kind === 'stall') {
        close();
        throw new StreamStallError(stallMessage);
      }
      if (outcome.kind === 'timeout') continue;
      if (outcome.kind === 'error') {
        close();
        throw outcome.error;
      }
      if (outcome.result.done) return;
      const item = outcome.result.value;
      // info 非进度项不翻转 awaitingFirst / 不重置截止（仍 yield 给消费者）
      if (isProgress(item)) {
        awaitingFirst = false;
        lastProgressAt = Date.now();
      }
      yield item;
    }
  } finally {
    close();
  }
}
