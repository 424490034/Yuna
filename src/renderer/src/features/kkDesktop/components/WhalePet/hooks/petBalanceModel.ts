/**
 * petBalanceModel — 余额分档纯函数（用量百分比 / 档位 / 气泡文案 / 素材池夹取 / 额度口径）。
 *
 * 档位下标直接复用动画配置导出（balanceTierIndex），本模块不重复实现分段公式；
 * 预算口径见 pickBalanceUsage 注释（设置无额度字段，以近 7 日日均用量 × 2 作为预算）。
 */
import type { PetModelPrice } from '../../../../../../../main/utils/petDesktop/petSettings';
import { balanceTierIndex } from '../consts/animationConfig';

/** 余额档位下标（0-5，0=最充足 5=见底） */
export type BalanceTier = 0 | 1 | 2 | 3 | 4 | 5;

// info 档位下标复用动画配置导出，避免两处分段公式漂移
export { balanceTierIndex };

/** 本地用量切片（用量报表日桶与今日汇总的最小契约） */
export type BalanceUsageInput = {
  /** 近 7 日日桶（按北京时间聚合） */
  days: ReadonlyArray<{ total: number }>;
  /** 今日汇总 */
  today: { total: number };
};

/** 本地用量预算口径结果 */
export type BalanceUsageSummary = {
  /** 已用（今日花费） */
  used: number;
  /** 预算（近 7 日日均花费 × 2；0 表示无可用预算） */
  limit: number;
};

/** 气泡明细入参 */
export type BalanceBubbleInput = {
  /** 用量百分比（0-100） */
  percent: number;
  /** 档位下标 */
  tier: BalanceTier;
  /** 已用文案（本地为花费，服务商为剩余额度） */
  usedText: string;
  /** 额度文案（本地为预算，服务商为最低可用阈值） */
  limitText: string;
  /** 服务商展示名（本地用量时为空） */
  providerLabel: string;
};

/** 已登记服务商候选（价目表中出现过的 provider） */
export type BalanceProviderCandidate = {
  /** 提供商运行时 key */
  providerId: string;
  /** 提供商展示名 */
  providerLabel: string;
};

/** 服务商额度摘要 */
export type BalanceProviderQuota = {
  /** 提供商展示名 */
  providerLabel: string;
  /** 剩余额度 */
  creditAmount: number;
  /** 最低可用阈值 */
  minCreditAmount: number;
};

/** 六档档位语义（与 events.balance 池下标一致） */
const BALANCE_TIER_HEADS: readonly string[] = [
  '余额充足，钱包鼓鼓的～',
  '余额还宽裕，放心用～',
  '余额用掉一半啦，留意着点～',
  '余额偏低，省着点花～',
  '余额告急，快见底啦～',
  '余额见底了…要充值啦！',
];

/** 数值归一：非有限值按 0 */
const toFinite = (value: number | undefined): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

/** 读取对象字段（对象判定 + 原样返回） */
const readRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

/**
 * 用量百分比：used / limit 四舍五入到 0-100。
 * limit <= 0（未配置预算）返回 0；used 超限夹到 100，负数夹到 0。
 */
export const computeBalancePercent = (used: number, limit: number): number => {
  const safeUsed = toFinite(used);
  const safeLimit = toFinite(limit);
  if (safeLimit <= 0) {
    return 0;
  }
  const ratio = (safeUsed / safeLimit) * 100;
  return Math.max(0, Math.min(100, Math.round(ratio)));
};

/**
 * 本地用量预算口径：
 * 设置中没有额度字段（不新增设置项），以「近 7 日日均花费 × 2」作为预算，
 * 已用取「今日花费」。日均 × 2 给单日高峰留一天缓冲，避免刚过日均就报见底。
 */
export const pickBalanceUsage = (input: BalanceUsageInput): BalanceUsageSummary => {
  /** 有效日桶花费 */
  const dayTotals = (input.days ?? []).map((day) => toFinite(day?.total));
  /** 日均花费（按窗口天数分摊；空窗口为 0） */
  const dailyAverage =
    dayTotals.length > 0 ? dayTotals.reduce((sum, total) => sum + total, 0) / dayTotals.length : 0;
  const limit = dailyAverage > 0 ? dailyAverage * 2 : 0;
  return { used: toFinite(input.today?.total), limit };
};

/** 六档气泡文案：档位语义 + 用量明细（明细缺失时只输出语义） */
export const buildBalanceBubble = (input: BalanceBubbleInput): string => {
  /** 档位语义（下标异常时回落第 0 档，防止越界） */
  const head = BALANCE_TIER_HEADS[input.tier] ?? BALANCE_TIER_HEADS[0];
  const usedText = input.usedText.trim();
  const limitText = input.limitText.trim();
  if (!usedText && !limitText) {
    return head;
  }
  /** 明细行（服务商带名；本地用量无前缀） */
  const detail = `${usedText}${limitText ? ` / ${limitText}` : ''}`;
  const prefix = input.providerLabel.trim() ? `${input.providerLabel.trim()}：` : '';
  return `${head}\n${prefix}${detail}`;
};

/**
 * 素材池夹取：按档位下标循环取用（素材未补齐时同一素材重复出现，空池返回空串）。
 * 负下标回绕到池尾，非有限下标回绕到池首。
 */
export const resolveBalancePool = (pool: readonly string[], index: number): string => {
  if (pool.length === 0) {
    return '';
  }
  const offset = Number.isFinite(index) ? Math.trunc(index) : 0;
  const at = ((offset % pool.length) + pool.length) % pool.length;
  return pool[at];
};

/** 价目表中登记过的服务商（按 providerId 去重，保持首次出现顺序） */
export const resolveProviderCandidates = (
  pricing: ReadonlyArray<PetModelPrice>,
): BalanceProviderCandidate[] => {
  /** providerId → 候选 */
  const candidates = new Map<string, BalanceProviderCandidate>();
  for (const price of pricing ?? []) {
    const providerId = (price?.providerId ?? '').trim();
    if (!providerId || candidates.has(providerId)) {
      continue;
    }
    const providerLabel = (price?.providerLabel ?? '').trim() || providerId;
    candidates.set(providerId, { providerId, providerLabel });
  }
  return [...candidates.values()];
};

/** 从快照中取服务商额度条目（known 且额度字段齐全才算可展示） */
const toProviderQuota = (provider: Record<string, unknown>): BalanceProviderQuota | null => {
  /** OAuth 凭证记录 */
  const oauthAuth = readRecord(provider.oauthAuth);
  /** 额度摘要 */
  const usage = readRecord(oauthAuth?.usage);
  if (!usage || usage.known !== true) {
    return null;
  }
  const creditAmount = typeof usage.creditAmount === 'number' ? usage.creditAmount : Number.NaN;
  const minCreditAmount =
    typeof usage.minCreditAmount === 'number' ? usage.minCreditAmount : Number.NaN;
  if (!Number.isFinite(creditAmount) || !Number.isFinite(minCreditAmount) || minCreditAmount <= 0) {
    return null;
  }
  const providerLabel =
    (typeof provider.displayName === 'string' && provider.displayName.trim()) ||
    (typeof oauthAuth?.provider === 'string' && oauthAuth.provider.trim()) ||
    (typeof provider.id === 'string' && provider.id.trim()) ||
    '服务商';
  return { providerLabel, creditAmount, minCreditAmount };
};

/**
 * 提取外部服务商额度：优先命中指定 providerId，
 * 其次命中展示名包含指定文案的服务商；未命中但存在唯一可用额度时直接取用。
 */
export const pickProviderQuota = (
  snapshot: unknown,
  preferredProviderId?: string,
): BalanceProviderQuota | null => {
  /** 设置快照根 */
  const root = readRecord(snapshot);
  /** 模型域 */
  const models = readRecord(root?.models);
  /** 提供商列表 */
  const providers = Array.isArray(models?.providers) ? models.providers : [];
  /** 全部可展示额度 */
  const quotas: BalanceProviderQuota[] = [];
  for (const raw of providers) {
    const provider = readRecord(raw);
    if (!provider) {
      continue;
    }
    const quota = toProviderQuota(provider);
    if (quota) {
      quotas.push(quota);
    }
  }
  if (quotas.length === 0) {
    return null;
  }
  const preferred = (preferredProviderId ?? '').trim();
  if (!preferred) {
    return quotas[0];
  }
  /** 指定 providerId 精确命中 */
  for (const raw of providers) {
    const provider = readRecord(raw);
    if (provider && typeof provider.id === 'string' && provider.id.trim() === preferred) {
      const quota = toProviderQuota(provider);
      if (quota) {
        return quota;
      }
    }
  }
  /** 展示名包含指定文案的兜底命中 */
  const lowered = preferred.toLowerCase();
  return (
    quotas.find((quota) => quota.providerLabel.toLowerCase().includes(lowered)) ?? quotas[0]
  );
};
