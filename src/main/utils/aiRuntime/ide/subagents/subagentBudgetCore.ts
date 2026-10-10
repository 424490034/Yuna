/**
 * subagentBudgetCore — 子代理步数软预算纯核心
 * 1. 软预算通知：接近硬上限时向每步请求尾部注入收尾引导，提醒模型输出最终报告，
 *    防止硬截断把产出拦腰截断（硬上限保持 maxToolRounds 不变，用户设置语义不被突破）
 * 2. 不限制（Infinity）与过短预算禁用软预算（无收尾空间或无上限可逼近）
 */

import type { ModelMessage } from 'ai';

/** 步数软预算（通知起点 + 硬上限） */
export interface SubagentStepBudget {
  /** 首个注入收尾通知的已完成 step 数（steps.length 达到该值即开始注入） */
  noticeFromStep: number;
  /** 硬上限（等于解析后的 maxToolRounds，本轮 stopWhen 语义不变） */
  hardStopAt: number;
}

/** 收尾通知注入起点比例（默认 80%：预留 20% 步数给模型收尾输出） */
const BUDGET_NOTICE_RATIO = 0.8;

/**
 * 解析子代理步数软预算
 * - 非有限正数（不限制）或小于 2：禁用（返回 null，prepareStep 不注入）
 * - 通知起点 = floor(硬上限 × 0.8)，且必须严格小于硬上限（至少留 1 步收尾）
 * @param maxSteps 解析后的工具步数上限（resolveAgentMaxStepsFromRaw 产物）
 */
export function resolveSubagentStepBudget(maxSteps: number): SubagentStepBudget | null {
  if (!Number.isFinite(maxSteps) || maxSteps <= 0) {
    return null;
  }
  const hardStopAt = Math.floor(maxSteps);
  if (hardStopAt < 2) {
    return null;
  }
  const noticeFromStep = Math.max(1, Math.floor(hardStopAt * BUDGET_NOTICE_RATIO));
  if (noticeFromStep >= hardStopAt) {
    return null;
  }
  return { noticeFromStep, hardStopAt };
}

/**
 * 判定当前 step 是否应注入收尾通知
 * @param completedSteps 已完成的 step 数（prepareStep 的 steps.length）
 * @param budget 软预算（null 视为禁用恒不注入）
 */
export function shouldInjectSubagentBudgetNotice(
  completedSteps: number,
  budget: SubagentStepBudget | null,
): boolean {
  if (!budget) {
    return false;
  }
  return completedSteps >= budget.noticeFromStep && completedSteps < budget.hardStopAt;
}

/**
 * 构造收尾引导通知文案（中文，短句直给，模型可一次读明白）
 * @param completedSteps 已完成 step 数（写入文案供模型感知余量）
 * @param budget 软预算
 */
export function buildSubagentBudgetNotice(
  completedSteps: number,
  budget: SubagentStepBudget,
): string {
  return (
    `[预算通知] 本任务已执行 ${completedSteps} 个工具步（上限 ${budget.hardStopAt}）。` +
    '请立即收尾：完成当前操作后直接输出最终结果摘要，不要发起新的探索或大范围操作。'
  );
}

/** prepareStep 入参（AI SDK prepareStep 签名的最小子集） */
interface BudgetPrepareStepParams {
  messages: ModelMessage[];
  steps?: readonly unknown[];
}

/** prepareStep 返回（仅覆盖 messages；其余参数透传缺省） */
interface BudgetPrepareStepResult {
  messages: ModelMessage[];
}

/**
 * 构造子代理软预算 prepareStep 函数：
 * - 预算禁用时返回 undefined（调用方条件展开，不挂 prepareStep）
 * - 达到通知起点后每步请求尾部追加收尾通知（每步重复注入保证存在，
 *   因 prepareStep 修改不落对话历史，仅注入当步请求）
 * @param maxSteps 解析后的工具步数上限
 */
export function buildSubagentBudgetPrepareStep(
  maxSteps: number,
): ((params: BudgetPrepareStepParams) => BudgetPrepareStepResult | undefined) | undefined {
  const budget = resolveSubagentStepBudget(maxSteps);
  if (!budget) {
    return undefined;
  }
  return ({ messages, steps }) => {
    const completedSteps = Array.isArray(steps) ? steps.length : 0;
    if (!shouldInjectSubagentBudgetNotice(completedSteps, budget)) {
      return undefined;
    }
    // info copy-on-write：末尾追加 user 角色收尾通知，原消息数组不变
    return {
      messages: [
        ...messages,
        { role: 'user', content: buildSubagentBudgetNotice(completedSteps, budget) },
      ],
    };
  };
}
