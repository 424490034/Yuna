/**
 * petBalanceSources — 余额播报计划组装（纯函数，不依赖 React）。
 *
 * 把「外部服务商额度 / 本地用量报表 / 失败兜底」统一转成播报计划，
 * hook 只负责请求、等待与出口调用，口径与文案集中在可单测的纯函数里。
 */
import type { PriceCurrency } from '../../../../../../../main/utils/petDesktop/petSettings';
import { formatCost, formatTokens } from '../utils/usageFormat';
import {
  buildBalanceBubble,
  balanceTierIndex,
  computeBalancePercent,
  pickBalanceUsage,
  type BalanceProviderQuota,
} from './petBalanceModel';

/** 播报计划（档位语义气泡 + 档位下标） */
export type BalanceAnnouncePlan = {
  /** 用量百分比（0-100） */
  percent: number;
  /** 档位下标（0-5） */
  tier: 0 | 1 | 2 | 3 | 4 | 5;
  /** 气泡全文 */
  bubble: string;
};

/** 本地用量报表最小契约（usage-report 推送切片） */
export type BalanceReportInput = {
  /** 统计币种 */
  currency?: PriceCurrency;
  /** 近 7 日日桶 */
  days: ReadonlyArray<{
    total: number;
    inputTokens?: number;
    outputTokens?: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
  }>;
  /** 今日汇总 */
  today: { total: number; tokens: number; currency?: PriceCurrency };
};

/** 单日 token 合计（输入 + 输出 + 缓存读 + 缓存写） */
const sumDayTokens = (day: BalanceReportInput['days'][number]): number =>
  (day.inputTokens ?? 0) +
  (day.outputTokens ?? 0) +
  (day.cacheReadTokens ?? 0) +
  (day.cacheWriteTokens ?? 0);

/** 组装播报计划（档位语义气泡由档位与明细合成） */
const makePlan = (input: {
  percent: number;
  usedText: string;
  limitText: string;
  providerLabel: string;
  notes: string[];
}): BalanceAnnouncePlan => {
  const tier = balanceTierIndex(input.percent);
  const head = buildBalanceBubble({
    percent: input.percent,
    tier,
    usedText: input.usedText,
    limitText: input.limitText,
    providerLabel: input.providerLabel,
  });
  const notes = input.notes.filter((note) => note.length > 0);
  return {
    percent: input.percent,
    tier,
    bubble: notes.length > 0 ? `${head}\n${notes.join('\n')}` : head,
  };
};

/**
 * 外部服务商额度计划：
 * 剩余额度越接近最低可用阈值越紧张，故以「最低阈值 / 剩余额度」作为紧张度百分比；
 * 剩余为 0 或负数直接按见底（100）。
 */
export const planProviderQuotaAnnounce = (quota: BalanceProviderQuota): BalanceAnnouncePlan => {
  const percent =
    quota.creditAmount <= 0
      ? 100
      : computeBalancePercent(quota.minCreditAmount, quota.creditAmount);
  return makePlan({
    percent,
    usedText: `剩余 ${quota.creditAmount}`,
    limitText: `最低可用 ${quota.minCreditAmount}`,
    providerLabel: quota.providerLabel,
    notes: [],
  });
};

/**
 * 本地用量计划：costEnabled 时按费用口径，关闭时按 token 口径
 * （关闭费用展示仍给出真实用量，不展示伪造金额）。
 * 预算不可用（日均为 0）时返回 null，由调用方给出说明气泡。
 */
export const planLocalUsageAnnounce = (input: {
  report: BalanceReportInput;
  costEnabled: boolean;
  notes: string[];
}): BalanceAnnouncePlan | null => {
  const { report, costEnabled, notes } = input;
  /** 今日汇总（缺省归零） */
  const today = report.today ?? { total: 0, tokens: 0 };
  /** 预算口径（费用关闭时按 token 计，仍给出真实用量） */
  const usage = pickBalanceUsage({
    days: (report.days ?? []).map((day) => ({ total: costEnabled ? day.total : sumDayTokens(day) })),
    today: { total: costEnabled ? today.total : today.tokens },
  });
  if (usage.limit <= 0) {
    return null;
  }
  /** 统计币种 */
  const currency: PriceCurrency = report.currency ?? today.currency ?? 'USD';
  return makePlan({
    percent: computeBalancePercent(usage.used, usage.limit),
    usedText: costEnabled
      ? `已用 ${formatCost(usage.used, currency)}`
      : `已用 ${formatTokens(usage.used)} tokens`,
    limitText: costEnabled
      ? `预算 ${formatCost(usage.limit, currency)}`
      : `预算 ${formatTokens(usage.limit)} tokens`,
    providerLabel: '',
    notes,
  });
};

/** 报表缺失时的说明文案 */
export const buildNoReportBubble = (notes: string[]): string =>
  ['这次没查到余额数据…', ...notes.filter((note) => note.length > 0)].join('\n');

/** 本地用量不可用时的说明文案 */
export const buildNoLocalUsageBubble = (notes: string[]): string =>
  ['本地用量统计暂不可用…', ...notes.filter((note) => note.length > 0)].join('\n');
