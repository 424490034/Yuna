/**
 * advisorFailureBackoffCore — advisor 连续失败退避的纯决策（无 IO、无模块状态）。
 *
 * 口径：
 * - 连续失败等待按 2 倍递增，单次等待上限 30s；
 * - 向下抖动（最多 25%），避免多会话同频重试打满网关；
 * - 错误文本中的重试提示（Retry-After / retry-after-ms / retry in Ns 等）优先提权；
 * - 仅网络/连接类与 5xx/超时类错误参与退避重试，鉴权/参数类 4xx 不重试。
 */

import { extractQuotaResetMs } from '../../core/fetchRetryQuotaCore';

/** 单次失败退避上限（毫秒） */
export const ADVISOR_FAILURE_BACKOFF_MAX_DELAY_MS = 30_000;

/** 退避起始等待（毫秒，首次失败等待） */
export const ADVISOR_FAILURE_BACKOFF_BASE_DELAY_MS = 1_000;

/** 向下抖动比例（最多衰减的比例） */
export const ADVISOR_FAILURE_BACKOFF_JITTER_RATIO = 0.25;

/** 普通失败重试次数上限（不含首次调用） */
export const ADVISOR_FAILURE_MAX_RETRIES = 2;

/** 退避计算入参 */
export interface AdvisorFailureBackoffInput {
  /** 连续失败序号（1 起；非法值按 1 处理） */
  attempt: number;
  /** 失败文本（用于提取重试提示） */
  failureText?: string;
  /** 退避起始等待（毫秒；<=0 表示不等待） */
  baseDelayMs: number;
  /** 单次等待上限（缺省 30s） */
  maxDelayMs?: number;
  /** 抖动随机源（缺省 Math.random；测试可注入） */
  random?: () => number;
  /** 抖动比例（缺省 0.25） */
  jitterRatio?: number;
}

/** 计算一次失败后的等待时长（毫秒）：指数退避 + 向下抖动 + 重试提示提权 + 上限 */
export function resolveAdvisorFailureBackoff(input: AdvisorFailureBackoffInput): number {
  // info 起始等待为非正数：不等待（保留原有限流退避开关语义）
  if (!Number.isFinite(input.baseDelayMs) || input.baseDelayMs <= 0) {
    return 0;
  }
  const maxDelayMs =
    input.maxDelayMs !== undefined && Number.isFinite(input.maxDelayMs) && input.maxDelayMs > 0
      ? input.maxDelayMs
      : ADVISOR_FAILURE_BACKOFF_MAX_DELAY_MS;
  // info 连续失败序号按 1 起算，非法序号按首次失败处理
  const attempt = Number.isFinite(input.attempt) && input.attempt >= 1 ? Math.floor(input.attempt) : 1;
  const backoff = Math.min(input.baseDelayMs * 2 ** (attempt - 1), maxDelayMs);
  const random = input.random ?? Math.random;
  const jitterRatio = clampJitterRatio(input.jitterRatio);
  const jittered = Math.max(0, Math.round(backoff * (1 - random() * jitterRatio)));
  // info 错误文本提示优先提权，且同样受上限约束
  const hint = extractQuotaResetMs(input.failureText);
  if (hint === undefined) {
    return jittered;
  }
  return Math.max(jittered, Math.min(hint, maxDelayMs));
}

/** 夹取抖动比例到 [0, 1)，非法值回退默认比例 */
function clampJitterRatio(raw: number | undefined): number {
  if (raw === undefined || !Number.isFinite(raw) || raw < 0) {
    return ADVISOR_FAILURE_BACKOFF_JITTER_RATIO;
  }
  return Math.min(raw, 0.99);
}

/** 判定错误是否可重试：显式 isRetryable 优先；无状态码按连接类处理 */
export function isAdvisorRetryableFailure(error: unknown): boolean {
  const shaped = error as { isRetryable?: unknown; statusCode?: unknown; status?: unknown } | null;
  if (typeof shaped?.isRetryable === 'boolean') {
    return shaped.isRetryable;
  }
  const status =
    typeof shaped?.statusCode === 'number'
      ? shaped.statusCode
      : typeof shaped?.status === 'number'
        ? shaped.status
        : undefined;
  // info 无状态码：网络/连接/流中断类，可重试
  if (status === undefined) {
    return true;
  }
  return status === 408 || status === 409 || status === 425 || status >= 500;
}

/** 拼接失败文本（错误消息 + cause 链，最多三层，供提示提取） */
export function resolveAdvisorFailureText(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 3 && current !== undefined && current !== null; depth += 1) {
    if (current instanceof Error) {
      if (current.message) {
        parts.push(current.message);
      }
      current = current.cause;
      continue;
    }
    if (typeof current === 'object') {
      const message = (current as { message?: unknown }).message;
      if (typeof message === 'string' && message.length > 0) {
        parts.push(message);
      }
      current = (current as { cause?: unknown }).cause;
      continue;
    }
    parts.push(String(current));
    break;
  }
  return parts.join(' ');
}
