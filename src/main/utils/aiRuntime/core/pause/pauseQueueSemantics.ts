/**
 * 暂停期排队语义
 *
 * 暂停期间：
 * - 新到达的 steer 消息**保持排队**（不丢弃、不注入）；
 * - 新到达的用户消息按既有队列策略处理（入队等空闲）；
 * - 恢复后按**入队顺序**投递。
 *
 * 实现落点：主循环在模型调用边界先驻留（`waitBeforeModelCall`），
 * 驻留期间不会执行 steer 出队动作（`takeSteerFollowUp`），
 * 条目原样留在队列中，恢复后由既有 FIFO 派发泵按入队顺序投递。
 * 本模块提供可单测的判定与排序原语，避免把暂停语义散落到队列实现里。
 */

/** 可排序的排队条目（需带单调入队序号） */
export interface QueuedSteerEntry {
  /** 入队序号（单调递增） */
  sequence: number;
}

/**
 * 暂停期是否暂缓投递 steer
 *
 * @param paused 门是否处于暂停态
 * @returns 暂停中返回 true（保持排队）
 */
export function shouldDeferSteerDelivery(paused: boolean): boolean {
  return paused;
}

/**
 * 恢复后按入队顺序投递
 *
 * @param entries 待投递条目（可含乱序）
 * @returns 按序号升序排列的副本（不改原数组）
 */
export function orderSteerDeliveries<T extends QueuedSteerEntry>(entries: readonly T[]): T[] {
  return [...entries].sort((left, right) => left.sequence - right.sequence);
}

/**
 * 恢复后应投递的条目（跳过已在暂停期消费的条目）
 *
 * @param entries 队列快照
 * @param consumedSequences 已在暂停期消费的序号集合
 * @returns 按入队顺序排列的待投递条目
 */
export function selectPendingSteerDeliveries<T extends QueuedSteerEntry>(
  entries: readonly T[],
  consumedSequences: ReadonlySet<number>,
): T[] {
  return orderSteerDeliveries(entries).filter((entry) => !consumedSequences.has(entry.sequence));
}
