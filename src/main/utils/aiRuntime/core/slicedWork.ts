/**
 * 分片工作核心
 *
 * 口径：
 * - 把一段长的同步工作写成生成器，每个 yield 都是可暂停点，让主线程在分片间处理输入与渲染；
 * - yield END_SLICE 表示下一个已知长步骤必须另起分片，避免把长步骤挤进当前分片；
 * - 首个分片同步执行：能在一个分片内完成的工作不额外消耗事件循环轮次。
 */

/** 已知长步骤标记：工作体在长步骤前 yield 它，长步骤随后另起分片执行 */
export const END_SLICE = Symbol('sliced-work.end-slice');

/** 分片工作体：yield undefined 表示可暂停，yield END_SLICE 表示长步骤边界 */
export type SlicedWork = Iterator<void | typeof END_SLICE>;

/** 单个分片占用主线程的时间上限（约半帧），保证输入与渲染不被卡住 */
export const WORK_SLICE_MS = 8;

/** 读取单调时钟（毫秒）；独立函数便于测试替换 */
function defaultNow(): number {
  return performance.now();
}

/** 分片推进选项 */
export interface SliceRunOptions {
  /** 单个分片时间上限（毫秒） */
  sliceMs?: number;
  /** 单调时钟注入（测试用） */
  now?: () => number;
}

/**
 * 推进工作体直到完成或当前分片用满时间
 *
 * 供上层预热协调器复用：协调器在两次调用之间让出宏任务并做预算判定。
 *
 * @param work 分片工作体
 * @param options 分片参数
 * @returns 工作体完成返回 true
 */
export function runWorkSlice(work: SlicedWork, options: SliceRunOptions = {}): boolean {
  const now = options.now ?? defaultNow;
  const sliceMs = options.sliceMs ?? WORK_SLICE_MS;
  const start = now();
  for (;;) {
    const step = work.next();
    if (step.done) {
      return true;
    }
    if (step.value === END_SLICE) {
      return false;
    }
    if (now() - start >= sliceMs) {
      return false;
    }
  }
}

/**
 * 以时间分片运行工作体，分片间让出一个宏任务
 *
 * @param work 分片工作体
 * @param options 分片参数
 * @returns 未完成时返回后续 Promise；首片即完成返回 undefined
 */
export function runSlicedWork(
  work: SlicedWork,
  options: SliceRunOptions = {},
): Promise<void> | undefined {
  return runWorkSlice(work, options) ? undefined : finishSlicedWork(work, options);
}

/** 首个分片之后的分片序列，每个分片前让出一个宏任务 */
async function finishSlicedWork(work: SlicedWork, options: SliceRunOptions): Promise<void> {
  for (;;) {
    await yieldToEventLoop();
    if (runWorkSlice(work, options)) {
      return;
    }
  }
}

/**
 * 一次性跑完工作体，忽略暂停点
 *
 * @param work 分片工作体
 * @returns 工作体返回值
 */
export function drainWork<T>(work: Iterator<void | typeof END_SLICE, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) {
      return step.value;
    }
  }
}

/**
 * 让出一个事件循环轮次
 *
 * 使用立即队列而非定时器：定时器堆在假时钟测试下可能被冻结，
 * 只推进自己截止时间的调用方会让停在那里的工作永远得不到执行。
 *
 * @returns 宏任务完成时 resolve
 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}
