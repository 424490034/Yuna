/**
 * usageLimitKindCore — 额度上限的「账单」与「时钟窗口」二分。
 *
 * 两者都不可自动重试，但用户处置不同：
 * - billing：余额/信用/消费上限耗尽，充值或更换账号才能恢复；
 * - window：按时间窗口计量的配额耗尽，等待窗口重置即可恢复。
 * 并发上限与每分钟节流属瞬态槽位，不进入本二分。
 */
import {
  isOpaqueStatusBody,
  isUsageLimitOutcome,
  parseRateLimitReason,
} from './llmErrorClassifyCore';

/** 额度上限类型 */
export type UsageLimitKind = 'billing' | 'window';

// info 余额/信用/充值类账单语义
const OUT_OF_CREDIT_PATTERN = /\bout of credit|\badd (?:more )?credit|\btop ?up\b/i;
const INSUFFICIENT_BALANCE_PATTERN = /insufficient.?balance/i;
// info 预付费信用耗尽（前置信用余额或信用被耗尽）
const CREDITS_EXHAUSTED_PATTERN =
  /\b(?:exceed\w*|insufficient|not enough)\b[^\n]{0,40}\bcredits?\b|\bcredits?\b[^\n]{0,40}\b(?:exhausted|depleted)\b/i;
// info 订阅权益墙（该账号无法服务该模型）
const CREDITS_REQUIRED_PATTERN = /\busage credits are required\b|\bcredits_required\b/i;
const PREPAID_BALANCE_PATTERN =
  /\busage_pricing_required\b|\bprepaid balance\b[^\n]{0,40}\b(?:used up|exhausted|depleted)\b/i;
// info 账户计费上限（spending capacity 属节流，\b 边界排除）
const SPEND_LIMIT_PATTERN = /spend(?:ing)?[\s_-]?(?:limit|cap)\b/i;
// info 402 账单语义（付款要求/账户停用/余额不足）
const STATUS_402_BILLING_PATTERN =
  /\b(?:payment(?:\s+is)?[-_.\s]*required|deactivated_workspace|insufficient.?(?:balance|account.?funds))\b/i;
// info 文档锚点标注的每分钟 token 节流：虽有计费措辞，仍属瞬态
const DASHSCOPE_TOKEN_LIMIT_DOC_PATTERN = /error-code[^()\s]*#token-limit/i;
const DASHSCOPE_TOKEN_LIMIT_MESSAGE_PATTERN =
  /\byou exceeded your current quota, please check your plan and billing details\b/i;

// info 判定 DashScope 类每分钟 token 节流
function isPerMinuteTokenThrottle(message: string): boolean {
  return (
    DASHSCOPE_TOKEN_LIMIT_DOC_PATTERN.test(message) &&
    DASHSCOPE_TOKEN_LIMIT_MESSAGE_PATTERN.test(message)
  );
}

/** 判定额度上限是否为账单类（余额/信用/消费上限），而非时钟窗口 */
export function isBillingCapUsageLimit(
  status: number | undefined,
  message: string | undefined,
): boolean {
  if (message === undefined) return false;
  // info 并发上限在非 402 状态属可重试节流
  if (parseRateLimitReason(message) === 'CONCURRENT_LIMIT' && status !== 402) return false;
  if (isPerMinuteTokenThrottle(message)) return false;
  if (status === 402) {
    if (isOpaqueStatusBody(message)) return true;
    if (STATUS_402_BILLING_PATTERN.test(message)) return true;
    const reason = parseRateLimitReason(message);
    return reason === 'QUOTA_EXHAUSTED' || reason === 'CONCURRENT_LIMIT';
  }
  return (
    OUT_OF_CREDIT_PATTERN.test(message) ||
    INSUFFICIENT_BALANCE_PATTERN.test(message) ||
    CREDITS_EXHAUSTED_PATTERN.test(message) ||
    CREDITS_REQUIRED_PATTERN.test(message) ||
    PREPAID_BALANCE_PATTERN.test(message) ||
    SPEND_LIMIT_PATTERN.test(message) ||
    /\binsufficient_quota\b/i.test(message)
  );
}

/**
 * 分类额度上限：非额度语义返回 undefined；账单类 billing，其余 window。
 */
export function classifyUsageLimitKind(
  status: number | undefined,
  message: string | undefined,
): UsageLimitKind | undefined {
  // info 账单措辞（余额/预付费/消费上限）即使未被通用额度文案命中，也属充值可解的账单上限
  if (isBillingCapUsageLimit(status, message)) {
    return 'billing';
  }
  return isUsageLimitOutcome(status, message) ? 'window' : undefined;
}
