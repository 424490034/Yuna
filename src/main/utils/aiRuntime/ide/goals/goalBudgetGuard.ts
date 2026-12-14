/**
 * goalBudgetGuard — 目标预算实时熔断纯核心
 * 提供步边界熔断的终态提示文案、子代理派发额度门文案与判定；
 * 只做纯计算，不改账、不依赖宿主，便于单测与跨调用方复用
 */

import type { Goal } from './goalModeCore';

/** 熔断提示中的 token 数展示（纯数字，避免环境影响格式化） */
function formatTokens(value: number): string {
  return String(Math.max(0, Math.floor(value)));
}

/**
 * 构造预算熔断的终态提示（正常结束语义，不标记失败）
 * @param goal 熔断时的目标（缺省/无预算返回 undefined，调用方不注入）
 */
export function buildGoalBudgetStopNotice(goal: Goal | undefined): string | undefined {
  if (!goal || goal.tokenBudget === undefined) {
    return undefined;
  }
  const used = formatTokens(goal.tokensUsed);
  const budget = formatTokens(goal.tokenBudget);
  return (
    `[目标预算熔断] 目标预算已用尽（已用 ${used} / 预算 ${budget} tokens），本轮已在步边界停止。` +
    '提高预算：/goal budget <更大额度>；结束目标：/goal drop。'
  );
}

/**
 * 子代理派发额度门判定：目标已耗尽（含轮内待入账用量）即拒绝派发
 * @param goal 线程当前目标（无目标/无预算不设门）
 * @param pendingTokens 轮内尚未过账的用量增量
 */
export function judgeGoalSpawnBudget(input: {
  goal: Goal | undefined;
  pendingTokens: number;
}): { allowed: boolean; message?: string } {
  const goal = input.goal;
  if (!goal || goal.tokenBudget === undefined) {
    return { allowed: true };
  }
  const used = goal.tokensUsed + Math.max(0, Math.floor(input.pendingTokens));
  if (used < goal.tokenBudget) {
    return { allowed: true };
  }
  return {
    allowed: false,
    message:
      `目标预算已用尽（${formatTokens(used)}/${formatTokens(goal.tokenBudget)} tokens），已拒绝派发子代理；` +
      '提高预算（/goal budget <更大额度>）或 /goal drop 后重试。',
  };
}
