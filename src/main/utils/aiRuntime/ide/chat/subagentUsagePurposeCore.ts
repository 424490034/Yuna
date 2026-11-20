/**
 * subagentUsagePurposeCore — 子代理轮用量用途归因（纯核心）。
 *
 * 口径：普通委派记 subagent；TaskCreate 步骤图派生的任务记 step，
 * 与主轮/子代理口径可区分，避免步骤用量混入子代理统计。
 */

/** 子代理轮用量用途 */
export type SubagentRoundUsagePurpose = 'subagent' | 'step';

/** 归因输入（仅读取任务上的显式标记） */
export interface SubagentUsagePurposeSource {
  /** 任务声明的用途 */
  usagePurpose?: 'subagent' | 'step';
}

/**
 * 解析子代理轮用量用途
 *
 * @param task 任务（含可选 usagePurpose）
 * @returns 归因用途
 */
export function resolveSubagentUsagePurpose(
  task: SubagentUsagePurposeSource,
): SubagentRoundUsagePurpose {
  return task.usagePurpose === 'step' ? 'step' : 'subagent';
}

/**
 * 构造子代理轮用量去重键
 *
 * @param taskId 任务 id
 * @param round 轮次
 * @param purpose 归因用途
 * @returns 逻辑用量键
 */
export function buildSubagentRoundUsageKey(
  taskId: string,
  round: number,
  purpose: SubagentRoundUsagePurpose,
): string {
  return `${purpose}:${taskId}#round-${round}`;
}
