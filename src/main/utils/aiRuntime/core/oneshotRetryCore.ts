/**
 * 一次性重试（幂等，最多重试一次）
 *
 * 口径：
 * - 仅对「可重试」错误重试一次，避免重复扣费；
 * - 不可重试错误直接抛出；
 * - 重试动作本身可注入，便于测试与复用既有传输层能力。
 */

/** 重试判定结果 */
export interface OneshotRetryDecision {
  /** 是否重试 */
  retry: boolean;
  /** 判定原因 */
  reason: 'retryable-error' | 'non-retryable' | 'already-retried';
}

/** 一次性重试入参 */
export interface OneshotRetryInput<T> {
  /** 执行动作 */
  run: (attempt: number) => Promise<T>;
  /** 错误可重试判定 */
  isRetryable: (error: unknown) => boolean;
  /** 重试前回调（可观测） */
  onRetry?: (error: unknown) => void;
}

/** 一次性重试结论 */
export interface OneshotRetryResult<T> {
  /** 结果值 */
  value: T;
  /** 实际尝试次数 */
  attempts: number;
  /** 是否发生过重试 */
  retried: boolean;
}

/**
 * 判定是否应当重试
 *
 * @param error 错误
 * @param attempts 已尝试次数
 * @param isRetryable 可重试判定
 * @returns 判定结论
 */
export function decideOneshotRetry(
  error: unknown,
  attempts: number,
  isRetryable: (error: unknown) => boolean,
): OneshotRetryDecision {
  if (attempts >= 2) {
    return { retry: false, reason: 'already-retried' };
  }
  if (!isRetryable(error)) {
    return { retry: false, reason: 'non-retryable' };
  }
  return { retry: true, reason: 'retryable-error' };
}

/**
 * 执行一次性重试（最多 2 次尝试，不重复扣费）
 *
 * @param input 重试入参
 * @returns 重试结论
 */
export async function runOneshotRetry<T>(input: OneshotRetryInput<T>): Promise<OneshotRetryResult<T>> {
  try {
    const value = await input.run(1);
    return { value, attempts: 1, retried: false };
  } catch (error) {
    const decision = decideOneshotRetry(error, 1, input.isRetryable);
    if (!decision.retry) {
      throw error;
    }
    input.onRetry?.(error);
    const value = await input.run(2);
    return { value, attempts: 2, retried: true };
  }
}
