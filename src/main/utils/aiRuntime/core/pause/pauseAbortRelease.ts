/**
 * 暂停独立解锁（单运行中止语义）
 *
 * 暂停与取消是两类语义：
 * - 暂停是**进程级协作动作**：解除靠 `resume()`；
 * - 取消是**单运行动作**：abort 只唤醒该运行的驻留，**不解除全局门**。
 *
 * 本模块只负责「门释放」与「单运行中止」的竞速结算，供暂停门核心与边界驻留复用。
 */

/** 驻留释放来源 */
export type PauseReleaseReason = 'resumed' | 'aborted';

/**
 * 等待门释放或单运行中止（先到先得）
 *
 * @param gatePromise 当前门的 pending promise（暂停中有效）
 * @param signal 单运行中止信号；缺省时只等门释放
 * @returns 释放来源：门恢复为 `resumed`，单运行中止为 `aborted`
 */
export async function raceGateRelease(
  gatePromise: Promise<void>,
  signal?: AbortSignal,
): Promise<PauseReleaseReason> {
  if (!signal) {
    await gatePromise;
    return 'resumed';
  }
  if (signal.aborted) {
    return 'aborted';
  }
  let onAbort: () => void = () => undefined;
  const abort = new Promise<void>((resolve) => {
    onAbort = () => resolve();
  });
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    await Promise.race([gatePromise, abort]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
  return signal.aborted ? 'aborted' : 'resumed';
}
