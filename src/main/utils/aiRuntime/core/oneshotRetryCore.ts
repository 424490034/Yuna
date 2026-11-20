/**
 * 一次性重试（幂等，最多重试一次）
 *
 * 口径：
 * - 仅对「可重试」错误重试一次，避免重复扣费；
 * - 不可重试错误直接抛出；
 * - 重试动作本身可注入，便于测试与复用既有传输层能力。
 */
import { isGatewayCredentialsExhaustedError } from './gatewayExhaustionCore';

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

// info 判断 unknown 是否为携带 HTTP 状态码的错误对象
function readStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const record = error as { status?: unknown; statusCode?: unknown };
  for (const value of [record.status, record.statusCode]) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return undefined;
}

// info 提取错误可读文本（含 cause 链）
function readErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) return typeof error === 'string' ? error : '';
  const cause = (error as { cause?: unknown }).cause;
  const causeText = cause instanceof Error ? cause.message : '';
  return error.message + ' ' + causeText;
}

// info 一次性重试的错误可重试判据：瞬时限流/服务端错误/网络抖动可重试，中止与 4xx 不重试
export function isRetryableOneshotError(error: unknown): boolean {
  // info 中止/超时属于调用方意图，不重试
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return false;
  }
  // info 网关耗尽上游凭证：网关密钥变更前重试必然失败
  if (isGatewayCredentialsExhaustedError(error)) {
    return false;
  }
  const status = readStatus(error);
  if (status === 429) return true;
  if (status !== undefined && status >= 500) return true;
  if (status !== undefined && status >= 400) return false;
  // info 无状态码时按瞬态文案识别（网络层错误、网关过载、200 但应答体非 JSON 的网关抖动等）
  return /overloaded|rate.?limit|too many requests|timed? ?out|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|network|temporar|unavailable|gateway|invalid json|not valid json|unexpected (?:end|token)|failed to parse/i.test(
    readErrorMessage(error),
  );
}
