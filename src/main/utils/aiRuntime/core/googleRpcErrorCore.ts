/**
 * googleRpcErrorCore — Google RESOURCE_EXHAUSTED 结构化细分。
 *
 * Google/Cloud Code Assist 的 429 错误体携带 google.rpc 详情：
 * - ErrorInfo.reason 给出容量/额度/泛化限流语义；
 * - QuotaFailure.violations 给出日配额、短窗口配额等维度；
 * - RetryInfo.retryDelay 给出建议等待时长。
 *
 * 结构化信息比文案更可靠：短窗口配额 + 长等待按额度处理，日配额/零配额
 * 直接判额度耗尽，其余保留为可短退避的限流。
 */
import { extractQuotaResetMs } from './fetchRetryQuotaCore';
import { asRecord } from './inBandStreamErrorCore';

/** 结构化细分可产出的限流原因（与主分类的公共子集） */
export type StructuredRateLimitReason =
  | 'QUOTA_EXHAUSTED'
  | 'RATE_LIMIT_EXCEEDED'
  | 'MODEL_CAPACITY_EXHAUSTED';

// info google.rpc 详情类型标识
const ERROR_INFO_TYPE = 'type.googleapis.com/google.rpc.ErrorInfo';
const QUOTA_FAILURE_TYPE = 'type.googleapis.com/google.rpc.QuotaFailure';
const RETRY_INFO_TYPE = 'type.googleapis.com/google.rpc.RetryInfo';
// info 长等待阈值：达到或超过 5 分钟按配额窗口而非瞬时限流处理
const LONG_RATE_LIMIT_DELAY_MS = 5 * 60 * 1000;
// info Antigravity 把日配额耗尽描述成模型容量，需要按额度处理
const MODEL_QUOTA_PATTERN = /\bexhausted your capacity on this model\b/i;

// info 从错误消息中提取首个 JSON 片段
export function parseJsonBody(errorMessage: string): Record<string, unknown> | undefined {
  const start = errorMessage.indexOf('{');
  const end = errorMessage.lastIndexOf('}');
  if (start < 0 || end < start) return undefined;
  try {
    return asRecord(JSON.parse(errorMessage.slice(start, end + 1)));
  } catch {
    return undefined;
  }
}

// info 按等待时长把短窗口限流与长周期配额二分
function reasonForRetryDelay(errorMessage: string): StructuredRateLimitReason {
  const delayMs = extractQuotaResetMs(errorMessage);
  return delayMs !== undefined && delayMs >= LONG_RATE_LIMIT_DELAY_MS
    ? 'QUOTA_EXHAUSTED'
    : 'RATE_LIMIT_EXCEEDED';
}

// info 读取配额违规是否命中日配额/零配额/短窗口
function classifyViolation(violation: Record<string, unknown>): 'long' | 'short' | undefined {
  const quotaValue = violation.quotaValue;
  if (
    (typeof quotaValue === 'string' || typeof quotaValue === 'number') &&
    /^\s*0+(?:\.0+)?\s*$/.test(String(quotaValue))
  ) {
    return 'long';
  }
  const quotaId = typeof violation.quotaId === 'string' ? violation.quotaId.toLowerCase() : '';
  const quotaMetric =
    typeof violation.quotaMetric === 'string' ? violation.quotaMetric.toLowerCase() : '';
  const combined = `${quotaId} ${quotaMetric}`;
  if (combined.includes('perday') || combined.includes('daily') || combined.includes('per_day')) {
    return 'long';
  }
  if (
    combined.includes('perminute') ||
    combined.includes('per_minute') ||
    combined.includes('persecond') ||
    combined.includes('per_second') ||
    combined.includes('per100seconds') ||
    combined.includes('per_100_seconds')
  ) {
    return 'short';
  }
  return undefined;
}

/**
 * 解析 RESOURCE_EXHAUSTED 的结构化细节；非该状态或无结论时返回 undefined。
 * 优先级：ErrorInfo 明确额度/容量 > QuotaFailure 日配额 > 泛化限流 + RetryInfo 时长二分。
 */
export function parseGoogleRpcRateLimitReason(
  errorMessage: string,
): StructuredRateLimitReason | undefined {
  const body = parseJsonBody(errorMessage);
  const error = asRecord(body?.error);
  const status = typeof error?.status === 'string' ? error.status.trim().toUpperCase() : '';
  if (status !== 'RESOURCE_EXHAUSTED' || !Array.isArray(error?.details)) {
    return undefined;
  }

  let sawGenericRateLimit = false;
  // info 第一优先级：ErrorInfo 的明确原因
  for (const value of error.details) {
    const detail = asRecord(value);
    if (detail?.['@type'] !== ERROR_INFO_TYPE || typeof detail.reason !== 'string') continue;
    switch (detail.reason.trim().toUpperCase()) {
      case 'MODEL_CAPACITY_EXHAUSTED':
      case 'MODEL_CAPACITY_EXCEEDED':
        return 'MODEL_CAPACITY_EXHAUSTED';
      case 'QUOTA_EXHAUSTED':
        return 'QUOTA_EXHAUSTED';
      case 'RATE_LIMIT_EXCEEDED':
        // info Antigravity 用同一原因表示按模型配额耗尽
        if (
          (typeof error.message === 'string' && MODEL_QUOTA_PATTERN.test(error.message)) ||
          MODEL_QUOTA_PATTERN.test(errorMessage)
        ) {
          return 'QUOTA_EXHAUSTED';
        }
        sawGenericRateLimit = true;
        break;
    }
  }

  // info 第二优先级：QuotaFailure 的日配额/零配额优先于短窗口
  let sawShortWindow = false;
  for (const value of error.details) {
    const detail = asRecord(value);
    if (detail?.['@type'] !== QUOTA_FAILURE_TYPE || !Array.isArray(detail.violations)) continue;
    for (const item of detail.violations) {
      const verdict = classifyViolation(asRecord(item) ?? {});
      if (verdict === 'long') return 'QUOTA_EXHAUSTED';
      if (verdict === 'short') sawShortWindow = true;
    }
  }
  if (sawShortWindow || sawGenericRateLimit) {
    return reasonForRetryDelay(errorMessage);
  }

  // info 第三优先级：孤立 RetryInfo 只按等待时长二分
  for (const value of error.details) {
    const detail = asRecord(value);
    if (detail?.['@type'] !== RETRY_INFO_TYPE) continue;
    if (extractQuotaResetMs(errorMessage) !== undefined) {
      return reasonForRetryDelay(errorMessage);
    }
  }
  return undefined;
}
