/**
 * 成本闸纯核心：会话/单日两档预算判定 + 轮次计价
 *
 * 口径：
 * - 两档预算独立判定，任一耗尽即拒付本轮；预算 0=不限，缺省配置恒放行；
 * - 预算与已消费金额统一按全局币种记账；币种切换时按当前汇率换算；
 * - 计价走「设置价目优先 → 内置目录回落」，并换算到全局币种；
 * - 金额比较统一舍入（4 位小数）：已耗 ≥ 预算即视为耗尽（零剩余视为耗尽）。
 */

import type { IdeUsageEvent } from './usageStatsService';
import {
  computeEventCost,
  findModelPrice,
  type PeakPricingContext,
} from '../../../petDesktop/petUsageCost';
import type { PetModelPrice } from '../../../petDesktop/petSettings';
import {
  convertPriceAmount,
  priceCurrencySymbol,
  type PriceCurrency,
} from '../../../../../shared/ide/petPricing';
import { queryModelPricingCard } from '../stats/pricingCatalog';
import type { PriceResolutionSource } from '../stats/pricingCatalogCore';
import { createUsageLedger, type UsageLedger } from './usageLedgerCore';
import {
  LOCAL_LLM_MODEL_ADDRESS_PREFIX,
  LOCAL_LLM_PROVIDER_ID,
} from '../../../../../shared/localLlm/contracts';

/**
 * 本地模型由本机推理，不依赖云端账户与用量配额，应跳过成本预算闸。
 * 显式本地地址或保留 providerId 均视为豁免。
 */
export function isLocalLlmCostGateExempt(input: {
  modelId?: string | null;
  providerKey?: string | null;
}): boolean {
  if (input.providerKey === LOCAL_LLM_PROVIDER_ID) {
    return true;
  }
  return (
    typeof input.modelId === 'string' &&
    input.modelId.startsWith(LOCAL_LLM_MODEL_ADDRESS_PREFIX)
  );
}

/** 两档预算（0=不限；金额按 currency 记账） */
export interface CostGateBudgets {
  /** 预算币种（全局统计币种） */
  currency: PriceCurrency;
  /** 会话档预算（按线程累计） */
  sessionBudget: number;
  /** 单日档预算（按本地日滚动） */
  dailyBudget: number;
}

/** 轮次用量（输入为 provider 回报总量，含缓存读/写） */
export interface GateTurnUsage {
  /** 输入 token 总量 */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读 token */
  cacheReadTokens?: number;
  /** 缓存写 token */
  cacheWriteTokens?: number;
}

/** 累计器状态（单日档按日键归属，跨日滚动清零） */
export interface CostGateSpendState {
  /** 记账币种 */
  currency: PriceCurrency;
  /** 会话档已耗 */
  sessionSpent: number;
  /** 单日档已耗 */
  dailySpent: number;
  /** 单日档归属日键 */
  dailyKey: string;
}

/** 拒付结论 */
export interface CostGateRefusal {
  /** 触发档位（external=外部预算上报余量耗尽） */
  scope: 'session' | 'daily' | 'external';
  /** 拒付时已耗 */
  spent: number;
  /** 触发的预算 */
  budget: number;
  /** 金额币种 */
  currency: PriceCurrency;
  /** 中文可操作提示（与轮前拦截类错误同形态透出） */
  message: string;
}

/** 轮末收口快照（供逐轮观测透出） */
export interface CostGateTurnRecord {
  /** 本轮成本 */
  turnCost: number;
  /** 金额币种 */
  currency: PriceCurrency;
  /** 单价解析来源 */
  priceSource: PriceResolutionSource;
  /** 会话档累计 */
  sessionSpent: number;
  /** 单日档累计 */
  dailySpent: number;
  /** 同一用量键重复入账被跳过时为 true（本轮成本未计入累计器） */
  duplicate?: boolean;
}

/** 金额统一舍入（4 位小数，比较口径防浮点尾差） */
export function roundMoney(value: number): number {
  return Number(value.toFixed(4));
}

/** 金额展示（不足一分且非零显 4 位小数，其余 2 位） */
export function formatMoney(amount: number, currency: PriceCurrency): string {
  const digits = amount !== 0 && Math.abs(amount) < 0.01 ? 4 : 2;
  return `${priceCurrencySymbol(currency)}${amount.toFixed(digits)}`;
}

/** 本地日键（YYYY-MM-DD；单日档滚动重置依据） */
export function dailyKeyOf(nowMs: number): string {
  const date = new Date(nowMs);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 预算金额归一（非有限/非正值归 0=不限） */
export function normalizeBudget(raw: unknown): number {
  const value = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * 入闸用量提取（收口共用）：总量缺省/全零/非有限返回 null 不入账
 *
 * @param input 入参：provider 总量 / 缓存读腿 / 缓存写腿
 * @returns 入闸用量；无效总量返回 null（不入账，与 usage 缺失口径一致）
 */
export function extractGateUsage(input: {
  total: { inputTokens?: number; outputTokens?: number } | undefined;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}): GateTurnUsage | null {
  const inputTokens = Number(input.total?.inputTokens ?? 0);
  const outputTokens = Number(input.total?.outputTokens ?? 0);
  // info 总量无效（缺省/全零/非有限）不入账：防脏数据虚增累计器
  if (
    !Number.isFinite(inputTokens) ||
    !Number.isFinite(outputTokens) ||
    !(inputTokens > 0 || outputTokens > 0)
  ) {
    return null;
  }
  return {
    inputTokens,
    outputTokens,
    ...(input.cacheReadTokens > 0 ? { cacheReadTokens: input.cacheReadTokens } : {}),
    ...(input.cacheWriteTokens > 0 ? { cacheWriteTokens: input.cacheWriteTokens } : {}),
  };
}

/** 按全局币种换算预算（币种一致时原样返回） */
export function convertCostGateBudgets(
  budgets: CostGateBudgets,
  targetCurrency: PriceCurrency,
  usdToCny: number
): CostGateBudgets {
  if (budgets.currency === targetCurrency) {
    return budgets;
  }
  return {
    currency: targetCurrency,
    sessionBudget: convertPriceAmount(budgets.sessionBudget, budgets.currency, targetCurrency, usdToCny),
    dailyBudget: convertPriceAmount(budgets.dailyBudget, budgets.currency, targetCurrency, usdToCny),
  };
}

/** 按全局币种换算消费状态（币种一致时原样返回） */
export function convertCostGateState(
  state: CostGateSpendState,
  targetCurrency: PriceCurrency,
  usdToCny: number
): CostGateSpendState {
  if (state.currency === targetCurrency) {
    return state;
  }
  return {
    currency: targetCurrency,
    sessionSpent: convertPriceAmount(state.sessionSpent, state.currency, targetCurrency, usdToCny),
    dailySpent: convertPriceAmount(state.dailySpent, state.currency, targetCurrency, usdToCny),
    dailyKey: state.dailyKey,
  };
}

/**
 * 按轮次单价解析链计价（设置价目优先 → 目录回落 → 未知记 0；换算到全局币种）
 * @param input 计价入参：模型 id / 轮次用量 / 价目表 / 全局币种上下文 / 当前时刻
 * @returns 本轮成本、币种与单价来源
 */
export function computeTurnCost(input: {
  modelId: string;
  usage: GateTurnUsage;
  pricing: readonly PetModelPrice[];
  ctx: PeakPricingContext;
  nowMs?: number;
}): { cost: number; currency: PriceCurrency; priceSource: PriceResolutionSource } {
  const pricing = [...input.pricing];
  const event: IdeUsageEvent = {
    at: input.nowMs ?? Date.now(),
    modelId: input.modelId,
    input: input.usage.inputTokens,
    output: input.usage.outputTokens,
    cacheRead: input.usage.cacheReadTokens ?? 0,
    cacheWrite: input.usage.cacheWriteTokens ?? 0,
  };
  const settingsPrice = findModelPrice(input.modelId, pricing);
  const priceSource: PriceResolutionSource = settingsPrice
    ? 'settings'
    : queryModelPricingCard(input.modelId, input.usage.inputTokens)
      ? 'catalog'
      : 'unknown';
  return {
    cost: computeEventCost(event, pricing, input.ctx).total,
    currency: input.ctx.currency,
    priceSource,
  };
}

/** 拒付结论构造（统一中文可操作文案通道） */
function refusalOf(
  scope: CostGateRefusal['scope'],
  spent: number,
  budget: number,
  currency: PriceCurrency,
  message: string
): CostGateRefusal {
  return { scope, spent, budget, currency, message };
}

/**
 * 两档预算判定（纯函数）
 *
 * @param input 判定入参：两档预算 / 累计器状态 / 当前时刻 / 汇率（状态币种不一致时换算用）
 * @returns 拒付结论；放行返回 undefined
 */
export function judgeCostGate(input: {
  budgets: CostGateBudgets;
  state: CostGateSpendState;
  nowMs: number;
  usdToCny?: number;
  externalRemainingUsd?: number;
}): CostGateRefusal | undefined {
  const currency = input.budgets.currency;
  const state = convertCostGateState(input.state, currency, input.usdToCny ?? 0);
  // info 外部预算上报优先裁定（未裁定形态：仅余量、无 reset 时间）：无余量即拒付而非放行
  if (input.externalRemainingUsd !== undefined) {
    const remaining = roundMoney(input.externalRemainingUsd);
    if (remaining <= 0) {
      return refusalOf(
        'external',
        0,
        0,
        currency,
        `成本闸拦截：外部预算上报余量为 ${formatMoney(remaining, currency)}，本轮请求未发送。请等待预算窗口重置，或在设置中调整成本闸预算。`
      );
    }
  }
  // info 会话档：已耗 ≥ 预算即耗尽（零剩余视为耗尽；舍入统一后比较防浮点尾差）
  const sessionBudget = input.budgets.sessionBudget;
  if (sessionBudget > 0) {
    const sessionSpent = roundMoney(state.sessionSpent);
    if (sessionSpent >= roundMoney(sessionBudget)) {
      return refusalOf(
        'session',
        sessionSpent,
        sessionBudget,
        currency,
        `成本闸拦截：本会话已耗 ${formatMoney(sessionSpent, currency)}，达到会话预算 ${formatMoney(sessionBudget, currency)}，本轮请求未发送。可开启新会话，或在设置中调高/清零（0=不限）会话预算。`
      );
    }
  }
  // info 单日档：日键翻篇视为未耗（滚动重置），同日已耗 ≥ 预算即耗尽
  const dailyBudget = input.budgets.dailyBudget;
  if (dailyBudget > 0 && dailyKeyOf(input.nowMs) === state.dailyKey) {
    const dailySpent = roundMoney(state.dailySpent);
    if (dailySpent >= roundMoney(dailyBudget)) {
      return refusalOf(
        'daily',
        dailySpent,
        dailyBudget,
        currency,
        `成本闸拦截：今日已耗 ${formatMoney(dailySpent, currency)}，达到单日预算 ${formatMoney(dailyBudget, currency)}，本轮请求未发送。可明日再试，或在设置中调高/清零（0=不限）单日预算。`
      );
    }
  }
  return undefined;
}

/**
 * 并入一笔成本（纯函数）
 *
 * @param input 入账入参：累计器状态 / 本笔成本 / 当前时刻
 * @returns 新累计器状态（成本 ≤0 时原样返回）
 */
export function recordCostGateSpend(input: {
  state: CostGateSpendState;
  cost: number;
  nowMs: number;
}): CostGateSpendState {
  // info 无成本不入账（与轮次归因零成本口径一致）；跨日键翻篇单日档先归零再入账（滚动重置）
  if (!(input.cost > 0)) {
    return input.state;
  }
  const dayKey = dailyKeyOf(input.nowMs);
  const dailySpent = dayKey === input.state.dailyKey ? input.state.dailySpent : 0;
  return {
    currency: input.state.currency,
    sessionSpent: roundMoney(input.state.sessionSpent + input.cost),
    dailySpent: roundMoney(dailySpent + input.cost),
    dailyKey: dayKey,
  };
}

/** 线程累计条目 */
interface CostGateThreadEntry {
  state: CostGateSpendState;
  lastActiveMs: number;
  /** 本线程已入账的用量键（同键重复结算不再计费） */
  claimedUsageKeys: UsageLedger;
}

/** 成本闸有态宿主（线程级累计器 + 判定/收口门面） */
export interface CostGateStore {
  /** 轮前判定：返回拒付结论或 undefined（无累计线程恒放行） */
  judge(
    threadId: string,
    budgets: CostGateBudgets,
    nowMs?: number,
    usdToCny?: number
  ): CostGateRefusal | undefined;
  /** 轮末收口：按同链计价并入累计器，返回快照供逐轮观测（usageKey 重复时跳过计费） */
  recordTurn(input: {
    threadId: string;
    modelId: string;
    usage: GateTurnUsage;
    pricing: readonly PetModelPrice[];
    ctx: PeakPricingContext;
    nowMs?: number;
    usageKey?: string;
  }): CostGateTurnRecord;
  /** 直接并入一笔已计价成本（未知价目时的兜底记账，不新增线程键） */
  recordCost(input: {
    threadId: string;
    cost: number;
    currency?: PriceCurrency;
    nowMs?: number;
  }): void;
}

/**
 * 创建成本闸有态宿主（maxThreads：线程容量上限，超出按最近活跃淘汰防无界增长）
 *
 * @returns 宿主实例
 */
export function createCostGateStore(options?: { maxThreads?: number }): CostGateStore {
  const maxThreads = options?.maxThreads ?? 512;
  const threads = new Map<string, CostGateThreadEntry>();
  return {
    judge(threadId, budgets, nowMs = Date.now(), usdToCny = 0) {
      const entry = threads.get(threadId);
      if (!entry) {
        return undefined;
      }
      return judgeCostGate({ budgets, state: entry.state, nowMs, usdToCny });
    },
    recordTurn(input) {
      const nowMs = input.nowMs ?? Date.now();
      const previous = threads.get(input.threadId);
      const turn = computeTurnCost({
        modelId: input.modelId,
        usage: input.usage,
        pricing: input.pricing,
        ctx: input.ctx,
        nowMs,
      });
      const claimedUsageKeys = previous?.claimedUsageKeys ?? createUsageLedger();
      if (input.usageKey && !claimedUsageKeys.claim(input.usageKey)) {
        const currentState = previous?.state ?? {
          currency: input.ctx.currency,
          sessionSpent: 0,
          dailySpent: 0,
          dailyKey: dailyKeyOf(nowMs),
        };
        return {
          turnCost: 0,
          currency: currentState.currency,
          priceSource: turn.priceSource,
          sessionSpent: currentState.sessionSpent,
          dailySpent: currentState.dailySpent,
          duplicate: true,
        };
      }
      // info 币种切换后懒换算：首次入账/判定时按当前汇率把旧累计换算到全局币种
      const previousState = previous
        ? convertCostGateState(previous.state, input.ctx.currency, input.ctx.usdToCny)
        : {
            currency: input.ctx.currency,
            sessionSpent: 0,
            dailySpent: 0,
            dailyKey: dailyKeyOf(nowMs),
          };
      const state = recordCostGateSpend({
        state: previousState,
        cost: turn.cost,
        nowMs,
      });
      // info 容量守卫：新线程写入前按最近活跃淘汰最旧线程（防无界增长）
      if (!previous && threads.size >= maxThreads) {
        const oldest = [...threads.entries()].sort(
          (a, b) => a[1].lastActiveMs - b[1].lastActiveMs
        )[0];
        if (oldest) {
          threads.delete(oldest[0]);
        }
      }
      threads.set(input.threadId, { state, lastActiveMs: nowMs, claimedUsageKeys });
      return {
        turnCost: turn.cost,
        currency: turn.currency,
        priceSource: turn.priceSource,
        sessionSpent: state.sessionSpent,
        dailySpent: state.dailySpent,
      };
    },
    recordCost(input) {
      // info 未知价目兜底：沿用线程既有币种，首次记账按传入币种初始化
      if (!(input.cost > 0)) {
        return;
      }
      const nowMs = input.nowMs ?? Date.now();
      const previous = threads.get(input.threadId);
      const currency = previous?.state.currency ?? input.currency ?? 'USD';
      const previousState = previous?.state ?? {
        currency,
        sessionSpent: 0,
        dailySpent: 0,
        dailyKey: dailyKeyOf(nowMs),
      };
      const state = recordCostGateSpend({ state: previousState, cost: input.cost, nowMs });
      if (!previous && threads.size >= maxThreads) {
        const oldest = [...threads.entries()].sort(
          (a, b) => a[1].lastActiveMs - b[1].lastActiveMs
        )[0];
        if (oldest) {
          threads.delete(oldest[0]);
        }
      }
      threads.set(input.threadId, {
        state,
        lastActiveMs: nowMs,
        claimedUsageKeys: previous?.claimedUsageKeys ?? createUsageLedger(),
      });
    },
  };
}
