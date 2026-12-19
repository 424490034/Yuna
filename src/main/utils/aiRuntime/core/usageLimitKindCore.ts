/**
 * usageLimitKindCore — 额度上限「账单 / 时钟窗口」二分的对外入口。
 *
 * 判定实现与通用额度分类同口径，统一由 llmErrorClassifyCore 维护，
 * 避免重试复核与分类使用两套口径导致计费墙被 x-should-retry 重新置为可重试。
 */

export {
  classifyUsageLimitKind,
  isBillingCapUsageLimit,
  type UsageLimitKind,
} from './llmErrorClassifyCore';
