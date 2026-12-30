/**
 * toolExecutionOrderCore — 工具准备与提交阶段的有序队列。
 *
 * 准备阶段按调用顺序串行，提交阶段也按调用顺序串行；两者相互独立，
 * 因此前一个调用的工具执行体可以在后一个调用准备期间继续运行。
 */

/** 工具调用有序阶段接口 */
export interface OrderedToolStages {
  /** 按调用顺序串行执行准备阶段（前置钩子、审批等） */
  prepare<T>(stage: () => Promise<T>): Promise<T>;
  /** 按调用顺序串行执行提交阶段（后置钩子、上下文入队等） */
  commit<T>(stage: () => Promise<T>): Promise<T>;
}

/**
 * 创建一个工具轮次内共享的有序阶段队列。
 * @returns 准备、提交两条互相独立的顺序链
 */
export function createOrderedToolStages(): OrderedToolStages {
  /** 准备阶段链尾：前一个准备完成后才执行下一个 */
  let prepareTail: Promise<void> = Promise.resolve();
  /** 提交阶段链尾：前一个提交完成后才执行下一个 */
  let commitTail: Promise<void> = Promise.resolve();

  /**
   * 把阶段追加到顺序链尾；无论当前阶段成功或失败，后续阶段都可继续。
   * @param tail 当前链尾
   * @param stage 待执行阶段
   * @returns 本次阶段结果与推进后的链尾
   */
  const enqueue = <T>(
    tail: Promise<void>,
    stage: () => Promise<T>,
  ): { result: Promise<T>; next: Promise<void> } => {
    /** 本次阶段结果：等待前序完成后求值 */
    const result = tail.then(stage);
    /** 推进后的链尾：吸收本次失败，避免阻塞后续独立调用 */
    const next = result.then(() => undefined, () => undefined);
    return { result, next };
  };

  return {
    prepare<T>(stage: () => Promise<T>): Promise<T> {
      /** 本次准备阶段及其推进后的链尾 */
      const entry = enqueue(prepareTail, stage);
      prepareTail = entry.next;
      return entry.result;
    },
    commit<T>(stage: () => Promise<T>): Promise<T> {
      /** 本次提交阶段及其推进后的链尾 */
      const entry = enqueue(commitTail, stage);
      commitTail = entry.next;
      return entry.result;
    },
  };
}
