/**
 * steeringInterruptCore — 工具执行中 live steering 协作式中断纯核心（洋葱圈 Core 层）
 * ：用户 steer 消息到达时，正在执行的工具经竞速提前让位——
 * 只读工具以 steer 标记文本作为工具结果返回（真实执行转后台吞尾），
 * 下一 step 由 prepareStep 注入 steering user 消息，模型立即消费纠偏；
 * 写工具（独占屏障）不参与竞速，等自然完成后在 step 边界注入。
 */

/** steer 命中时作为工具结果返回的标记文本（成功语义：不打断轮次，模型读到后自行取舍） */
export const STEERING_TOOL_NOTICE =
  '[steering interrupt: the user interjected while this tool was running, so its result is incomplete; treat that new input as the priority — it supersedes conflicting prior instructions. Re-read it, incorporate it into the current work, and do not abandon that work unless the user says so; acknowledge it via the steering tool]';

/** steer 竞速结果：completed=工具先完成（携带真实返回值）；steered=steer 先到（工具让位） */
export type SteerRaceOutcome<T> =
  | { kind: 'completed'; value: T }
  | { kind: 'steered' };

/**
 * 工具执行与 steer 信号竞速：
 * - steer 信号先中止 → steered（真实执行转 background 吞尾继续，副作用自行收场）
 * - 工具先完成 → completed（透传真实返回值，含抛错——由调用方 await outcome 再透传）
 * 败者 promise 一律挂 .catch 防未处理拒绝；无信号时直接等工具完成。
 */
export function raceToolExecuteWithSteer<T>(args: {
  executePromise: Promise<T>;
  steerSignal?: AbortSignal;
}): { outcome: Promise<SteerRaceOutcome<T>>; background: Promise<void> } {
  const { executePromise, steerSignal } = args;
  // info 败者吞尾：真实执行的错误不冒泡（steered 场景结果已由标记文本替代）
  const background: Promise<void> = executePromise.then(
    () => undefined,
    () => undefined,
  );
  const outcome = (async (): Promise<SteerRaceOutcome<T>> => {
    if (!steerSignal) {
      return { kind: 'completed', value: await executePromise };
    }
    const steerWinner = new Promise<'steer'>((resolve) => {
      if (steerSignal.aborted) {
        resolve('steer');
        return;
      }
      steerSignal.addEventListener('abort', () => resolve('steer'), {
        once: true,
      });
    });
    const winner = await Promise.race([
      executePromise.then(
        () => 'tool' as const,
        () => 'tool' as const,
      ),
      steerWinner,
    ]);
    if (winner === 'steer') {
      return { kind: 'steered' };
    }
    return { kind: 'completed', value: await executePromise };
  })();
  return { outcome, background };
}
