/**
 * resolveEscalationCore — 暂存预览强制 resolve 的纯决策核心。
 *
 * 口径：
 * - 有 pending 预览且上一步未调用 resolve/reject 时，按软需求升级计数决定是否强制；
 * - 需求满足或达到上限即清理，防强制空转；
 * - 不支持强制工具选择的 provider 不强制，保持 auto；
 * - 纯函数，供主轮 prepareStep 与单测共享。
 */

import {
  observeSoftToolEscalation,
  type SoftToolEscalationState,
} from './providerStopRecoveryCore';

/** 决策输入 */
export interface PendingResolveDecisionInput {
  /** 当前 pending 需求 id（null 表示无 pending） */
  requirementId: string | null;
  /** 上一步已完成的工具调用 */
  lastToolCalls: ReadonlyArray<{ toolName?: string }>;
  /** 软需求升级计数（原地更新） */
  escalation: SoftToolEscalationState;
  /** provider 是否支持强制工具选择 */
  supportsForcedToolChoice: boolean;
}

/** 决策结果 */
export interface PendingResolveDecision {
  /** 需强制调用的工具名（undefined 表示不强制） */
  forceToolName?: string;
  /** 是否清理当前 pending 需求（满足或放弃） */
  clearRequirement: boolean;
}

/**
 * 计算暂存预览的强制 resolve 决策
 *
 * @param input 决策输入
 * @returns 决策结果
 */
export function decidePendingResolveToolChoice(
  input: PendingResolveDecisionInput,
): PendingResolveDecision {
  if (input.requirementId === null) {
    return { clearRequirement: false };
  }
  const satisfied = input.lastToolCalls.some(
    (call) => call.toolName === 'resolve' || call.toolName === 'reject',
  );
  const decision = observeSoftToolEscalation(input.escalation, {
    requirementId: input.requirementId,
    satisfied,
  });
  if (decision.action === 'abandon') {
    return { clearRequirement: true };
  }
  if (decision.action === 'force' && input.supportsForcedToolChoice) {
    return { forceToolName: 'resolve', clearRequirement: false };
  }
  return { clearRequirement: false };
}
