/**
 * streamTerminalGraceCore — 终态宽限收尾。
 *
 * 行为异常的 OpenAI 兼容服务器会送达终态 chunk 却不发 [DONE]、也不关连接；
 * 无此保护消费者会在已成功的轮次上挂到空闲看门狗、被误报为超时。
 * 消费者标记逻辑终态后，源保持静默超过宽限窗口即干净结束迭代（非错误）。
 */
import { deferred } from './streamIdleIteratorCore';

/** 终态宽限迭代器选项 */
export interface TerminalGraceIteratorOptions {
  // info 每次拉取前读取：消费者认定逻辑终态的 epoch ms（undefined 表示流中）
  finishedAtMs: () => number | undefined;
  // info 终态后的排水预算（ms；截止固定于 finishedAtMs()+graceMs，尾项不延长）
  graceMs: number;
  // info 宽限窗口关闭且源仍打开时调用（通常用于中止底层请求）
  onGraceEnd?: () => void;
}

// info 在宽限窗口内拉取下一项；窗口关闭返回 done 并触发 onGraceEnd
async function nextWithinGrace<TItem>(
  iterator: AsyncIterator<TItem>,
  options: TerminalGraceIteratorOptions,
): Promise<IteratorResult<TItem>> {
  const finishedAtMs = options.finishedAtMs();
  if (finishedAtMs === undefined) return iterator.next();
  const remainingMs = finishedAtMs + options.graceMs - Date.now();
  if (remainingMs <= 0) {
    options.onGraceEnd?.();
    return { done: true, value: undefined };
  }
  const nextPromise = iterator.next();
  const timeout = deferred<'timeout'>();
  const timerId = setTimeout(() => timeout.resolve('timeout'), remainingMs);
  timerId.unref?.();
  try {
    const outcome = await Promise.race([nextPromise, timeout.promise]);
    if (outcome !== 'timeout') return outcome;
    // info 被放弃的读取会在 onGraceEnd 中止传输后结算（多半拒绝），标记已处理
    nextPromise.catch(() => undefined);
    options.onGraceEnd?.();
    return { done: true, value: undefined };
  } finally {
    clearTimeout(timerId);
  }
}

// info 吞掉源尾项直至结束或宽限关闭，随后释放
async function drainWithinGrace<TItem>(
  iterator: AsyncIterator<TItem>,
  options: TerminalGraceIteratorOptions,
): Promise<void> {
  try {
    while (!(await nextWithinGrace(iterator, options)).done) {
      // info 消费者已接受响应，尾项内容无意义
    }
  } catch {
    // info 消费者完成后传输错误无法改变其结果
  } finally {
    const returnPromise = iterator.return?.();
    if (returnPromise) void Promise.resolve(returnPromise).catch(() => undefined);
  }
}

/**
 * 在消费者标记逻辑终态且源保持静默超过短宽限窗口后，干净结束迭代。
 * 消费者在 finishedAtMs 置位后提前 break 时，源持续排水至 [DONE]/EOF 或同一宽限截止。
 */
export async function* iterateWithTerminalGrace<TItem>(
  iterable: AsyncIterable<TItem>,
  options: TerminalGraceIteratorOptions,
): AsyncGenerator<TItem> {
  const iterator = iterable[Symbol.asyncIterator]();
  let consumerStopped = false;
  try {
    while (true) {
      const result = await nextWithinGrace(iterator, options);
      if (result.done) return;
      consumerStopped = true;
      yield result.value;
      consumerStopped = false;
    }
  } finally {
    if (consumerStopped && options.finishedAtMs() !== undefined) {
      void drainWithinGrace(iterator, options);
    } else {
      const returnPromise = iterator.return?.();
      if (returnPromise) void Promise.resolve(returnPromise).catch(() => undefined);
    }
  }
}
