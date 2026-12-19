/**
 * costDashboardTypes — 消耗统计视图契约（主进程与渲染层共用形状）
 *
 * 口径：
 * - 金额统一由 petUsageCost.computeEventCost 计算并折算到全局币种；
 * - token 分项按未缓存输入 / 输出 / 缓存读 / 缓存写四腿，total 为四腿之和；
 * - 日/周/月桶与用途分组均与用量事件同口径，可相互对账。
 */

import type { IdeUsageEvent } from '../chat/usageStatsService';
import type { PeakPricingContext } from '../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../petDesktop/petSettings';
import type { PriceCurrency } from '../../../../../shared/ide/petPricing';
import type { AgentType, UsageEventKind } from './usageEventClassCore';

/** token 明细 */
export interface CostTokenBuckets {
  /** 未缓存输入 token */
  input: number;
  /** 输出 token */
  output: number;
  /** 缓存读取 token */
  cacheRead: number;
  /** 缓存写入 token */
  cacheWrite: number;
  /** 总 token（四桶之和） */
  total: number;
}

/** 费用明细 */
export interface CostMoneyBuckets {
  /** 输入（缓存未命中）费用 */
  input: number;
  /** 输出费用 */
  output: number;
  /** 缓存读取费用 */
  cacheRead: number;
  /** 缓存写入费用 */
  cacheWrite: number;
  /** 合计 */
  total: number;
}

/** 看板输入事件（在用量事件上可选携带 AI credits） */
export interface CostDashboardEvent extends IdeUsageEvent {
  /** AI credits 纳额度（缺失=未知，显式 0 有效） */
  aiuNano?: number;
}

/** 汇总行（总量 / 按天 / 按模型 / 按提供商共用） */
export interface CostDashboardRow extends CostMoneyBuckets {
  /** 汇总币种（全局统计币种） */
  currency: PriceCurrency;
  /** token 明细 */
  tokens: CostTokenBuckets;
  /** 计费事件数 */
  turnCount: number;
  /** 已定价事件数（命中设置价目或内建目录） */
  pricedTurnCount: number;
  /** 缺价事件数（未知价，不得按 0 混入已定价合计） */
  unpricedTurnCount: number;
  /** AI credits 合计（NULL=未知，不得降级为 0） */
  aiuNano: number | null;
}

/** 按天行 */
export interface CostDashboardDay extends CostDashboardRow {
  /** 本地日期（YYYY-MM-DD） */
  dayKey: string;
}

/** 按周/月桶行 */
export interface CostDashboardBucketRow extends CostDashboardRow {
  /** 桶键（日/周 YYYY-MM-DD，月 YYYY-MM） */
  bucketKey: string;
  /** 桶起点（含） */
  startMs: number;
  /** 桶终点（不含） */
  endMs: number;
}

/** 按模型行 */
export interface CostDashboardModelRow extends CostDashboardRow {
  /** 模型 id */
  modelId: string;
  /** 运行时 provider key（可能为空） */
  providerId: string;
}

/** 按提供商行 */
export interface CostDashboardProviderRow extends CostDashboardRow {
  /** 运行时 provider key（空值归入 unknown） */
  providerId: string;
}

/** 按用途行 */
export interface CostDashboardPurposeRow extends CostDashboardRow {
  /** 归一后的用途名 */
  purpose: string;
  /** 归类 */
  kind: UsageEventKind;
}

/** 按归类行 */
export interface CostDashboardKindRow extends CostDashboardRow {
  /** 归类 */
  kind: UsageEventKind;
}

/** 按代理来源行 */
export interface CostDashboardAgentTypeRow extends CostDashboardRow {
  /** 代理来源 */
  agentType: AgentType;
}

/** 模型单价行（每百万 token，已折算全局币种） */
export interface CostDashboardPricingRow {
  /** 运行时 provider key */
  providerId: string;
  /** 模型 id */
  modelId: string;
  /** 计价币种（全局统计币种） */
  currency: PriceCurrency;
  /** 输入单价 */
  inputPerMillion: number;
  /** 输出单价 */
  outputPerMillion: number;
  /** 缓存读取单价 */
  cacheReadPerMillion: number;
  /** 缓存写入单价 */
  cacheWritePerMillion: number;
  /** 单价来源（设置价目 / 内建目录） */
  source: 'settings' | 'catalog';
}

/** 明细行（CSV 导出用） */
export interface CostDashboardDetailRow extends CostMoneyBuckets {
  /** 事件时间戳 */
  at: number;
  /** 模型 id */
  modelId: string;
  /** 运行时 provider key */
  providerId: string;
  /** 会话线程 id */
  threadId: string;
  /** 对话模式 */
  mode: string;
  /** 事件用途 */
  purpose: string;
  /** 本地模型网关 id（本地网关调用事件） */
  gatewayId?: string;
  /** 本地模型网关展示名（本地网关调用事件） */
  gatewayName?: string;
  /** token 明细 */
  tokens: CostTokenBuckets;
  /** 该事件是否缺价（未知价；显式 0 仍为已定价） */
  unpriced: boolean;
  /** 代理来源 */
  agentType: AgentType;
  /** AI credits 纳额度（NULL=未知，不得降级为 0） */
  aiuNano: number | null;
}

/** 消耗统计输入 */
export interface CostDashboardInput {
  /** 用量事件（可为只读；可携带 AI credits） */
  events: readonly CostDashboardEvent[];
  /** 区间起点（含） */
  fromMs: number;
  /** 区间终点（含） */
  toMs: number;
  /** 设置价目表（优先于内建目录） */
  pricing: readonly PetModelPrice[];
  /** 峰值/币种上下文 */
  ctx: PeakPricingContext;
}

/** 消耗统计结果 */
export interface CostDashboardResult {
  /** 全局统计币种 */
  currency: PriceCurrency;
  /** 区间起点 */
  fromMs: number;
  /** 区间终点 */
  toMs: number;
  /** 区间总量（去重后） */
  totals: CostDashboardRow;
  /** 按本地日期分桶（仅含有事件的日期） */
  daily: CostDashboardDay[];
  /** 按本地周分桶（周一为起点） */
  weekly: CostDashboardBucketRow[];
  /** 按本地月分桶 */
  monthly: CostDashboardBucketRow[];
  /** 按 provider + 模型聚合 */
  byModel: CostDashboardModelRow[];
  /** 按 provider 聚合 */
  byProvider: CostDashboardProviderRow[];
  /** 按用途聚合 */
  byPurpose: CostDashboardPurposeRow[];
  /** 按归类聚合 */
  byKind: CostDashboardKindRow[];
  /** 按代理来源聚合 */
  byAgentType: CostDashboardAgentTypeRow[];
  /** 区间内命中的模型单价 */
  pricing: CostDashboardPricingRow[];
  /** 逐事件明细（按时间倒序） */
  details: CostDashboardDetailRow[];
  /** 逻辑去重跳过的重复事件数 */
  duplicatesSkipped: number;
}
