/**
 * subagentRequestBudgetCore — 子代理请求预算阶梯纯核心
 *
 * 目标：按「模型请求次数」识别空转，而不是只看墙钟时间：
 * - 到软预算：注入一次收尾提醒，要求开始收敛；
 * - 到 1.5 倍软预算：强制禁用工具，逼出最终报告；
 * - 宽限若干次请求后仍不收尾：硬停（由 stopWhen 兜底）。
 * 说明：默认 60/90/95 高于默认 maxToolRounds=50；默认配置下由步数预算在最后一步
 * 强制收尾，请求预算主要覆盖 maxToolRounds 放宽/不限制的场景。
 * 纯函数 + 轻量状态，不读取设置、不派发轮次、不调用模型。
 */

import type { ModelMessage } from 'ai';
import { compressSubagentMidTurnMessages } from './subagentMidTurnCompactCore';

/** 普通子代理软请求预算（每个任务累计的模型请求数） */
export const SUBAGENT_REQUEST_BUDGET_DEFAULT = 60;

/** 只读/聚焦子代理软请求预算（explore/seance 等） */
export const SUBAGENT_REQUEST_BUDGET_FOCUSED = 30;

/** 强制收尾阈值倍率（软预算 × 1.5） */
export const SUBAGENT_REQUEST_STOP_MULTIPLIER = 1.5;

/** 强制收尾后的宽限请求数：仍不收尾则硬停 */
export const SUBAGENT_REQUEST_STOP_GRACE = 5;

/** 请求预算档位（软预算 / 强制收尾线 / 硬停线） */
export interface SubagentRequestBudget {
  /** 软预算：首次注入收尾提醒的请求数 */
  softBudget: number;
  /** 强制收尾线：禁用工具逼出最终报告的请求数 */
  forceWrapUpAt: number;
  /** 硬停线：宽限耗尽后由 stopWhen 终止的请求数 */
  hardStopAt: number;
}

/** 预算阶梯阶段 */
export type SubagentRequestBudgetStage =
  | 'normal'
  | 'notice'
  | 'force-wrap-up'
  | 'hard-stop';

/** 跨轮预算状态（每任务一份；只记录已发出的阶梯动作） */
export interface SubagentRequestBudgetState {
  /** 软预算收尾提醒是否已注入 */
  noticeSent: boolean;
  /** 强制收尾指令是否已注入 */
  wrapUpSent: boolean;
  /** 硬停阶段是否已进入 */
  hardStopSent: boolean;
}

/** 创建空的请求预算状态 */
export function createSubagentRequestBudgetState(): SubagentRequestBudgetState {
  return {
    noticeSent: false,
    wrapUpSent: false,
    hardStopSent: false,
  };
}

/**
 * 解析请求预算
 * @param options.focused 只读/聚焦子代理（explore/seance）使用更低的预算
 * @param options.configured 显式配置；0 或负数表示关闭该守卫
 * @returns 预算档位；关闭时返回 null
 */
export function resolveSubagentRequestBudget(options?: {
  focused?: boolean;
  configured?: number;
}): SubagentRequestBudget | null {
  const configured = options?.configured;
  const softRaw =
    configured === undefined
      ? options?.focused
        ? SUBAGENT_REQUEST_BUDGET_FOCUSED
        : SUBAGENT_REQUEST_BUDGET_DEFAULT
      : Math.trunc(configured);
  if (!Number.isFinite(softRaw) || softRaw <= 0) {
    return null;
  }
  const forceWrapUpAt = Math.ceil(softRaw * SUBAGENT_REQUEST_STOP_MULTIPLIER);
  return {
    softBudget: softRaw,
    forceWrapUpAt,
    hardStopAt: forceWrapUpAt + SUBAGENT_REQUEST_STOP_GRACE,
  };
}

/**
 * 判定当前请求数所处阶段
 * @param requests 累计模型请求数
 * @param budget 预算档位（null 表示关闭）
 * @param state 跨轮状态（用于避免重复注入软提醒）
 * @returns 当前阶段
 */
export function evaluateSubagentRequestBudget(
  requests: number,
  budget: SubagentRequestBudget | null,
  state: SubagentRequestBudgetState,
): SubagentRequestBudgetStage {
  if (!budget) {
    return 'normal';
  }
  const count = Math.max(0, Math.trunc(requests));
  if (count >= budget.hardStopAt) {
    return 'hard-stop';
  }
  if (count >= budget.forceWrapUpAt) {
    return 'force-wrap-up';
  }
  if (count >= budget.softBudget && !state.noticeSent) {
    return 'notice';
  }
  return 'normal';
}

/**
 * 是否到达硬停线（供 stopWhen 使用）
 * @param requests 累计模型请求数
 * @param budget 预算档位（null 表示关闭）
 * @returns 到达硬停线返回 true
 */
export function shouldHardStopSubagentRequestBudget(
  requests: number,
  budget: SubagentRequestBudget | null,
): boolean {
  if (!budget) {
    return false;
  }
  return Math.max(0, Math.trunc(requests)) >= budget.hardStopAt;
}

/**
 * 构造软预算收尾提醒文案
 * @param requests 当前累计请求数
 * @param budget 预算档位
 * @returns 收尾提醒文本
 */
export function buildSubagentRequestBudgetNotice(
  requests: number,
  budget: SubagentRequestBudget,
): string {
  return (
    `[预算通知] 本子任务已发起 ${Math.max(0, Math.trunc(requests))} 次模型请求（软预算 ${budget.softBudget}）。` +
    '请立即收尾：完成当前操作后直接输出最终结果摘要，不要再发起新的探索或大范围操作。' +
    `到 ${budget.forceWrapUpAt} 次请求时工具会被强制禁用，届时必须交回已有发现。`
  );
}

/**
 * 构造强制收尾指令：禁用工具，要求 partial 报告
 * @param requests 当前累计请求数
 * @param budget 预算档位
 * @returns 强制收尾文本
 */
export function buildSubagentRequestWrapUpInstruction(
  requests: number,
  budget: SubagentRequestBudget,
): string {
  return (
    `[预算耗尽] 本子任务已发起 ${Math.max(0, Math.trunc(requests))} 次模型请求（软预算 ${budget.softBudget}，` +
    `强制收尾线 ${budget.forceWrapUpAt}）。工具已禁用，不能再发起任何工具调用。` +
    '请仅基于已完成的工作输出最终报告：结论、已核实的关键路径/证据、未核实项与建议下一步。' +
    '最后一行必须输出 `[status: partial]`。'
  );
}

/** prepareStep 入参（AI SDK prepareStep 签名的最小子集） */
interface RequestBudgetPrepareStepParams {
  /** 本步请求消息（只读使用；返回时 copy-on-write 追加） */
  messages: ModelMessage[];
  /** 本步之前已完成的 step 列表 */
  steps?: readonly unknown[];
}

/** prepareStep 返回（只覆盖本步请求） */
export interface SubagentRequestBudgetPrepareStepResult {
  /** 覆盖本步消息（copy-on-write 追加收尾提醒） */
  messages?: ModelMessage[];
  /** 空数组表示本步禁用全部工具（逼出纯文本报告） */
  activeTools?: never[];
  /** 强制模型直接输出文本 */
  toolChoice?: 'none';
}

/**
 * 构造请求预算 prepareStep
 * - 未到软预算返回 undefined（消息原样发送）；
 * - 到软预算追加一次收尾提醒；
 * - 到强制收尾线追加指令并禁用工具；
 * - 到硬停线继续禁用工具，由外层 stopWhen 终止。
 * @param options.budget 预算档位（null 返回 undefined）
 * @param options.state 跨轮状态（原地更新）
 * @param options.priorSteps 跨轮已消耗步数供给器（yield 恢复后预算延续）
 * @returns prepareStep 函数；预算关闭时返回 undefined
 */
export function buildSubagentRequestBudgetPrepareStep(options: {
  budget: SubagentRequestBudget | null;
  state: SubagentRequestBudgetState;
  priorSteps?: () => number;
}):
  | ((params: RequestBudgetPrepareStepParams) =>
      SubagentRequestBudgetPrepareStepResult | undefined)
  | undefined {
  const { budget, state } = options;
  if (!budget) {
    return undefined;
  }
  return ({ messages, steps }) => {
    // info 跨轮累计：yield 恢复续跑后预算延续，纯等待轮由账本保证不计步
    const prior = options.priorSteps?.() ?? 0;
    const requests = prior + (Array.isArray(steps) ? steps.length : 0);
    const stage = evaluateSubagentRequestBudget(requests, budget, state);
    if (stage === 'notice') {
      state.noticeSent = true;
      return {
        messages: [
          ...messages,
          {
            role: 'user',
            content: buildSubagentRequestBudgetNotice(requests, budget),
          },
        ],
      };
    }
    if (stage === 'force-wrap-up') {
      // info 强制收尾指令只注入一次；后续 step 仅保持工具禁用，避免重复堆叠消息
      const firstWrapUp = !state.wrapUpSent;
      state.wrapUpSent = true;
      // info 首次强制收尾前做轮内压缩：截断较早大段正文/工具结果，为最终报告腾出窗口
      const compacted = firstWrapUp
        ? compressSubagentMidTurnMessages(messages)
        : { messages };
      return {
        ...(firstWrapUp
          ? {
              messages: [
                ...compacted.messages,
                {
                  role: 'user' as const,
                  content: buildSubagentRequestWrapUpInstruction(requests, budget),
                },
              ],
            }
          : {}),
        activeTools: [],
        toolChoice: 'none',
      };
    }
    if (stage === 'hard-stop') {
      state.hardStopSent = true;
      return {
        activeTools: [],
        toolChoice: 'none',
      };
    }
    return undefined;
  };
}
