/**
 * judgeCostGate — 判官成本门宿主适配
 *
 * 口径：判官/后台判定复用会话成本闸的累计器与两档预算；
 * 每次尝试前按线程累计判定、成功后按真实 usage 记账；
 * 未知价目按可配置的单次兜底成本入账，保证预算阈值仍然生效。
 */

import type {
  JudgmentCostGate,
  JudgmentCostRefusal,
} from '../../core/judgment/judgmentRunner';
import type { PetModelPrice } from '../../../petDesktop/petSettings';
import type { PeakPricingContext } from '../../../petDesktop/petUsageCost';
import {
  computeTurnCost,
  type CostGateBudgets,
  type CostGateStore,
} from './costGateCore';

/** 判官成本门宿主入参（超过 3 个字段按对象入参） */
export interface ThreadJudgeCostGateOptions {
  /** 会话线程标识（与主轮共享累计器） */
  threadId: string;
  /** 两档预算（0=不限） */
  budgets: CostGateBudgets;
  /** 设置价目表 */
  pricing: readonly PetModelPrice[];
  /** 峰谷/币种上下文 */
  ctx: PeakPricingContext;
  /** 成本闸有态宿主 */
  store: CostGateStore;
  /** 未知价目时每次调用的兜底成本（缺省 0=不记账） */
  fallbackCostPerCall?: number;
  /** 时钟源（测试可注入） */
  now?: () => number;
}

/**
 * 将判官调用接入会话成本闸：返回可按候选尝试判定的成本门。
 *
 * @param options 线程 / 预算 / 价目 / 宿主
 * @returns 判官成本门
 */
export function createThreadJudgeCostGate(
  options: ThreadJudgeCostGateOptions,
): JudgmentCostGate {
  const now = options.now ?? Date.now;
  return {
    admit({ candidateId, attempt }): JudgmentCostRefusal | undefined {
      // info 尝试维度仅用于观测；预算判定按线程累计（与主轮同门，币种换算口径一致）
      void candidateId;
      void attempt;
      const refusal = options.store.judge(
        options.threadId,
        options.budgets,
        now(),
        options.ctx.usdToCny,
      );
      if (!refusal) {
        return undefined;
      }
      return {
        scope: refusal.scope,
        spent: refusal.spent,
        budget: refusal.budget,
        currency: refusal.currency,
        message: refusal.message,
      };
    },
    record({ candidateId, usage }): void {
      // info 失败尝试无 usage：不记账，避免虚增累计器
      if (!usage || !(usage.inputTokens > 0 || usage.outputTokens > 0)) {
        return;
      }
      const nowMs = now();
      const turn = computeTurnCost({
        modelId: candidateId,
        usage,
        pricing: options.pricing,
        ctx: options.ctx,
        nowMs,
      });
      if (turn.priceSource !== 'unknown') {
        options.store.recordTurn({
          threadId: options.threadId,
          modelId: candidateId,
          usage,
          pricing: options.pricing,
          ctx: options.ctx,
          nowMs,
        });
        return;
      }
      // info 未知价目：按可配置单次兜底成本入账（0=不记账）
      const fallback = options.fallbackCostPerCall ?? 0;
      if (fallback > 0) {
        options.store.recordCost({
          threadId: options.threadId,
          cost: fallback,
          currency: options.ctx.currency,
          nowMs,
        });
      }
    },
  };
}
