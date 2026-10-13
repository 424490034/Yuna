/**
 * mainTurnBudgetCore — 主对话轮步数软预算纯核心（两档收尾引导）
 * 1. 一级提醒（默认 80%）：接近硬上限时向每步请求尾部注入「准备收尾」提示，
 *    提醒模型收敛探索、把产出写全，避免硬截断把结果拦腰截断。
 * 2. 二级强制收尾（默认 95%）：进一步逼近硬上限时注入更强提示，要求立即输出最终结论。
 * 硬上限语义不变（stopWhen 仍为解析后的 maxToolRounds）；不限制（Infinity）与过短预算禁用。
 * 与子代理软预算（subagentBudgetCore）同思路、独立实现：主轮需两档且文案面向主对话。
 */

/** 主轮步数软预算（一级提醒起点 + 二级强制收尾起点 + 硬上限） */
export interface MainTurnStepBudget {
  /** 一级提醒注入起点（已完成 step 达到该值即注入收尾提醒） */
  noticeFromStep: number;
  /** 二级强制收尾注入起点（已完成 step 达到该值即注入强制收尾） */
  finalNoticeFromStep: number;
  /** 硬上限（等于解析后的 maxToolRounds，本轮 stopWhen 语义不变） */
  hardStopAt: number;
}

/** 一级收尾提醒起点比例（默认 80%：预留 20% 步数给模型收尾收敛） */
const BUDGET_NOTICE_RATIO = 0.8;

/** 二级强制收尾起点比例（默认 95%：仅剩极少余量，必须立即收口） */
const BUDGET_FINAL_NOTICE_RATIO = 0.95;

/**
 * 解析主轮步数软预算
 * - 非有限正数（不限制）或小于 2：禁用（返回 null，prepareStep 不注入）
 * - 一级起点 = floor(硬上限 × 0.8)，二级起点 = floor(硬上限 × 0.95)，均严格小于硬上限
 * @param maxSteps 解析后的工具步数上限（resolveAgentMaxStepsFromRaw 产物）
 */
export function resolveMainTurnStepBudget(maxSteps: number): MainTurnStepBudget | null {
  if (!Number.isFinite(maxSteps) || maxSteps <= 0) {
    return null;
  }
  const hardStopAt = Math.floor(maxSteps);
  if (hardStopAt < 2) {
    return null;
  }
  const noticeFromStep = Math.max(1, Math.floor(hardStopAt * BUDGET_NOTICE_RATIO));
  const finalNoticeFromStep = Math.max(
    noticeFromStep,
    Math.floor(hardStopAt * BUDGET_FINAL_NOTICE_RATIO),
  );
  if (noticeFromStep >= hardStopAt) {
    return null;
  }
  return { noticeFromStep, finalNoticeFromStep, hardStopAt };
}

/**
 * 构造当前 step 的收尾通知文案（无则返回 undefined，调用方不注入）
 * - completedSteps ≥ 二级起点：强制收尾（要求立即输出最终结论，不再发起新工具调用）
 * - completedSteps ≥ 一级起点：常规收尾提醒（收敛探索、写入产出）
 * @param completedSteps 已完成的 step 数（prepareStep 的 steps.length）
 * @param budget 软预算（null 视为禁用恒不注入）
 */
export function buildMainTurnBudgetNotice(
  completedSteps: number,
  budget: MainTurnStepBudget | null,
): string | undefined {
  if (!budget || completedSteps >= budget.hardStopAt) {
    return undefined;
  }
  if (completedSteps >= budget.finalNoticeFromStep) {
    return (
      `[预算通知] 本任务已执行 ${completedSteps} 个工具步（上限 ${budget.hardStopAt}），余量极少。` +
      '请立即停止新的探索与工具调用，直接输出最终结论与已完成的产出摘要。'
    );
  }
  if (completedSteps >= budget.noticeFromStep) {
    return (
      `[预算通知] 本任务已执行 ${completedSteps} 个工具步（上限 ${budget.hardStopAt}）。` +
      '请尽快收敛：完成当前关键操作后写出最终结果摘要，避免开启新的大范围探索。'
    );
  }
  return undefined;
}
