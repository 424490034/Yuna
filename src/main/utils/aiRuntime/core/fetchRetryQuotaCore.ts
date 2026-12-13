/**
 * fetchRetryQuotaCore — 从错误 body 抽取配额重置时延。
 *
 * 覆盖 8 类常见 body 文案：
 *  - `reset after 18h31m10s` / `10m15s` / `39s`（账户配额窗口）
 *  - `Please retry in 250ms` / `Please retry in 12s`
 *  - `"retryDelay": "34.074824224s"`（JSON detail 字段）
 *  - `try again in 5 min` / `try again in ~158 min` / `try again in 2h`
 *  - `Resets in 3 days` / `Resets in 2hr 15min`
 *  - `will reset at 2026-09-01 09:44:51` / `将在 ... 重置`（绝对重置戳）
 *  - `retry-after-ms=98497000` / `retry-after-ms: 7200000`
 *
 * 多条信号并存时取最长匹配；解析出的非正值（显式 retry-after-ms=0 或已过期的
 * 绝对重置戳）保留为 0，表示 provider 明确要求「立即重试」；无任何信号返回
 * undefined（由调用方走 naive 兜底退避）。
 */
import {
  extractResetStampMs,
  type HeadersLike,
  type ResetHintOptions,
} from './retryAfterCore';

// info "reset after 1h2m3s" / "10m15s" / "39s"
const QUOTA_RESET_PATTERN = /reset after (?:(\d+)h)?(?:(\d+)m)?(\d+(?:\.\d+)?)s/i;
// info "Please retry in 250ms" / "Please retry in 12s"
const PLEASE_RETRY_PATTERN = /Please retry in ([0-9.]+)(ms|s)/i;
// info JSON 字段 "retryDelay": "34.074824224s"
const RETRY_DELAY_FIELD_PATTERN = /"retryDelay":\s*"([0-9.]+)(ms|s)"/i;
// info "try again in ~158 min." / "try again in 2h"
const TRY_AGAIN_PATTERN =
  /try again in\s+~?\s*([0-9.]+)\s*(ms|sec|s|minutes?|mins?|m|hours?|hrs?|h)\b/i;
// info "Resets in 3 days" / "will reset in 2h"
const WILL_RESET_IN_PATTERN =
  /(?:will\s+)?resets?\s+in\s+~?\s*([0-9.]+)\s*(ms|sec|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)\b/i;
// info "Resets in 2hr 15min" / "reset in 9 hours 45 minutes"（复合余数，小时+分钟均计入）
const RESET_IN_HR_MIN_PATTERN =
  /resets?\s+in\s+~?\s*(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\s*(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)\b/i;
// info "retry-after-ms=98497000" / "retry-after-ms: 7200000"
const RETRY_AFTER_MS_BODY_PATTERN = /\bretry-after-ms\s*[:=]\s*([0-9]+)\b/i;

// info 额度上限响应头前缀（x-ratelimit-limit-req-minute 等）与标准无后缀头
const RATE_LIMIT_LIMIT_HEADER_PATTERN = /^x-ratelimit-limit(?:-[a-z0-9-]+)?$/;

/**
 * 读取第一个显式声明零额度的 x-ratelimit-limit* 响应头名。
 * 零额度表示当前套餐对该模型没有任何配额，等待窗口重置不会恢复，
 * 因此调用方应快速失败而不是进入长退避。
 * @param headers 响应头容器（Headers / 普通对象）
 * @returns 头名（小写）；无零额度头返回 undefined
 */
export function getZeroRateLimitHeader(headers: HeadersLike): string | undefined {
  if (!headers) return undefined;
  if (headers instanceof Headers) {
    for (const [name, value] of headers) {
      const normalized = name.toLowerCase();
      if (RATE_LIMIT_LIMIT_HEADER_PATTERN.test(normalized) && value.trim() === '0') {
        return normalized;
      }
    }
    return undefined;
  }
  for (const [key, value] of Object.entries(headers)) {
    const normalized = key.toLowerCase();
    if (
      RATE_LIMIT_LIMIT_HEADER_PATTERN.test(normalized) &&
      typeof value === 'string' &&
      value.trim() === '0'
    ) {
      return normalized;
    }
  }
  return undefined;
}

// info 单位 → 毫秒系数（无匹配返回 undefined）
function unitToMs(unit: string): number | undefined {
  switch (unit.toLowerCase()) {
    case 'ms':
      return 1;
    case 's':
    case 'sec':
      return 1000;
    case 'm':
    case 'min':
    case 'mins':
    case 'minute':
    case 'minutes':
      return 60_000;
    case 'h':
    case 'hr':
    case 'hrs':
    case 'hour':
    case 'hours':
      return 3_600_000;
    case 'd':
    case 'day':
    case 'days':
      return 86_400_000;
    default:
      return undefined;
  }
}

/** body 配额解析选项 */
export type QuotaResetOptions = ResetHintOptions;

/**
 * 从 body 抽取配额重置时延（ms）。
 * 最长匹配优先；显式零保留为 0；无信号返回 undefined。
 */
export function extractQuotaResetMs(
  body: string | undefined,
  options?: QuotaResetOptions,
): number | undefined {
  if (!body) return undefined;
  let longest: number | undefined;
  let retryNow = false;

  // info 正值参与最长竞争；非正值置 retryNow
  const consider = (ms: number | undefined): void => {
    if (ms === undefined) return;
    if (ms > 0) {
      if (longest === undefined || ms > longest) longest = ms;
    } else {
      retryNow = true;
    }
  };

  const quotaMatch = QUOTA_RESET_PATTERN.exec(body);
  if (quotaMatch) {
    const hours = quotaMatch[1] ? Number.parseInt(quotaMatch[1], 10) : 0;
    const minutes = quotaMatch[2] ? Number.parseInt(quotaMatch[2], 10) : 0;
    const seconds = Number.parseFloat(quotaMatch[3] ?? '');
    if (!Number.isNaN(seconds)) {
      const totalMs = ((hours * 60 + minutes) * 60 + seconds) * 1000;
      consider(totalMs > 0 ? totalMs : undefined);
    }
  }

  const compoundMatch = RESET_IN_HR_MIN_PATTERN.exec(body);
  if (compoundMatch?.[1] && compoundMatch[2]) {
    const hours = Number.parseFloat(compoundMatch[1]);
    const minutes = Number.parseFloat(compoundMatch[2]);
    if (Number.isFinite(hours) && Number.isFinite(minutes) && minutes > 0) {
      consider(hours * 3_600_000 + minutes * 60_000);
    }
  }

  const resetInMatch = WILL_RESET_IN_PATTERN.exec(body);
  if (resetInMatch?.[1]) {
    const value = Number.parseFloat(resetInMatch[1]);
    const unitMs = unitToMs(resetInMatch[2] ?? '');
    if (Number.isFinite(value) && value > 0 && unitMs !== undefined) consider(value * unitMs);
  }

  const retryAfterMsMatch = RETRY_AFTER_MS_BODY_PATTERN.exec(body);
  if (retryAfterMsMatch?.[1]) {
    const ms = Number(retryAfterMsMatch[1]);
    if (Number.isFinite(ms)) consider(ms);
  }

  for (const pattern of [PLEASE_RETRY_PATTERN, RETRY_DELAY_FIELD_PATTERN, TRY_AGAIN_PATTERN]) {
    const match = pattern.exec(body);
    if (!match?.[1]) continue;
    const value = Number.parseFloat(match[1]);
    const unitMs = unitToMs(match[2] ?? '');
    if (Number.isFinite(value) && value > 0 && unitMs !== undefined) consider(value * unitMs);
  }

  const stampMs = extractResetStampMs(body, options);
  if (stampMs !== undefined) consider(stampMs);

  if (longest !== undefined) return longest;
  return retryNow ? 0 : undefined;
}
