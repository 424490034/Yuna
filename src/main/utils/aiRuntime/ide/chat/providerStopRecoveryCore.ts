/**
 * providerStopRecoveryCore — provider 特殊停止原因识别与续跑预算纯核心。
 * 仅做分类与带次数上限的续跑/停止决策，只依赖纯解析核心，不读设置、不发请求。
 */

import { hasLeak } from '../../core/dialect/leakGuard';

/** provider 停止原因分类：暂停轮次 / DSML 标记泄漏 / 无特殊原因 */
export type ProviderStopKind = 'paused-turn' | 'dsml-leak' | 'none';

/** 单轮停止观测：原始停止原因、是否已发起工具调用、assistant 正文 */
export interface ProviderStopObservation {
  /** provider 返回的原始 finish reason */
  rawFinishReason?: string;
  /** 本轮是否已发起工具调用 */
  hadToolCalls: boolean;
  /** 本轮 assistant 可见正文 */
  assistantText: string;
  /** 本轮正文流中是否已检出并剥离协议泄漏（可见正文已无标记时仍可判定） */
  protocolLeakDetected?: boolean;
}

/** 续跑预算状态：暂停轮次续跑次数与 DSML 纠正提示次数 */
export interface ProviderStopRecoveryState {
  /** 已使用的 pause_turn 续跑次数 */
  pausedTurnRounds: number;
  /** 已使用的 DSML 泄漏纠正提示次数 */
  dsmlLeakNudges: number;
}

/** pause_turn 续跑次数上限（provider 级上限；用户基础预算可能更早停止） */
export const PAUSED_TURN_CONTINUATION_LIMIT = 8;

/** DSML 泄漏纠正提示次数上限 */
export const DSML_LEAK_NUDGE_LIMIT = 2;

/** 单个软工具需求连续强制升级次数上限（强制选择必然产生调用，仍不满足即放弃强制防空转） */
export const MAX_SOFT_TOOL_ESCALATIONS = 3;

/** DSML 结构标记匹配式：竖线包裹的 DSML 后接结构关键字，或 tool_calls 模板标记；兼容全角竖线且大小写不敏感 */
const DSML_STRUCTURE_MARKER =
  /[|｜]DSML[|｜]\s*(?:tool_calls|invoke|parameter|calls)\b|[|｜]tool(?:▁|_)?calls[|｜]/i;

/** 引号代码块匹配式：围栏代码块或行内代码，用于排除模型刻意展示的示例 */
const QUOTED_CODE_PATTERN = /```[\s\S]*?(?:```|$)|`[^`\n]*`/g;

/** 去除引号代码块，避免把模型展示的示例标记误判为泄漏 */
function stripQuotedCode(text: string): string {
  return text.replace(QUOTED_CODE_PATTERN, '');
}

/** DSML 泄漏时注入的简短英文纠正提示 */
const DSML_LEAK_NUDGE =
  'Your tool call was written as plain text and never executed. Re-issue it as a real tool call, or reply in plain text if no tool is needed.';

/** 创建零值续跑预算状态 */
export function createProviderStopRecoveryState(): ProviderStopRecoveryState {
  return { pausedTurnRounds: 0, dsmlLeakNudges: 0 };
}

/** 原地清零续跑预算状态 */
export function resetProviderStopRecoveryState(state: ProviderStopRecoveryState): void {
  state.pausedTurnRounds = 0;
  state.dsmlLeakNudges = 0;
}

/**
 * 分类单轮停止原因：
 * 优先识别 pause_turn；无工具调用且正文含 DSML 结构标记时判定泄漏；其余为 none。
 */
export function classifyProviderStop(observation: ProviderStopObservation): ProviderStopKind {
  // 去除空白后的停止原因
  const finishReason = observation.rawFinishReason?.trim();
  if (finishReason === 'pause_turn') {
    return 'paused-turn';
  }

  // 无工具调用时才可能把结构标记写成纯文本；流式过滤器已剥离的 DSML 块按泄漏处理
  if (!observation.hadToolCalls) {
    if (observation.protocolLeakDetected === true) {
      return 'dsml-leak';
    }
    const visibleText = stripQuotedCode(observation.assistantText);
    if (hasLeak(visibleText) || DSML_STRUCTURE_MARKER.test(visibleText)) {
      return 'dsml-leak';
    }
  }

  return 'none';
}

/** 续跑/停止决策：不处理、继续（可带纠正提示）或停止（带可操作说明） */
export type ProviderStopRecoveryDecision =
  | { action: 'none' }
  | { action: 'continue'; reason: 'paused-turn' | 'dsml-leak'; nudge?: string }
  | { action: 'stop'; reason: 'paused-turn-limit' | 'dsml-leak-limit'; message: string };

/**
 * 观测单轮停止并给出决策：
 * 有工具调用或普通停止时清零预算；pause_turn 与 DSML 泄漏各自累计到上限后停止。
 */
export function observeProviderStop(
  state: ProviderStopRecoveryState,
  observation: ProviderStopObservation,
): ProviderStopRecoveryDecision {
  // 已发起工具调用说明本轮正常推进，预算清零
  if (observation.hadToolCalls) {
    resetProviderStopRecoveryState(state);
    return { action: 'none' };
  }

  // 当前停止原因分类
  const kind = classifyProviderStop(observation);

  if (kind === 'none') {
    resetProviderStopRecoveryState(state);
    return { action: 'none' };
  }

  if (kind === 'paused-turn') {
    // 达到上限后停止自动续跑
    if (state.pausedTurnRounds >= PAUSED_TURN_CONTINUATION_LIMIT) {
      return {
        action: 'stop',
        reason: 'paused-turn-limit',
        message: `模型连续 ${PAUSED_TURN_CONTINUATION_LIMIT} 次以 pause_turn 结束且未发起工具调用，已停止自动续跑。请检查请求是否过于宽泛，或手动继续。`,
      };
    }
    state.pausedTurnRounds += 1;
    return { action: 'continue', reason: 'paused-turn' };
  }

  // DSML 标记泄漏：达到提示上限后停止自动纠正
  if (state.dsmlLeakNudges >= DSML_LEAK_NUDGE_LIMIT) {
    return {
      action: 'stop',
      reason: 'dsml-leak-limit',
      message: `模型连续 ${DSML_LEAK_NUDGE_LIMIT} 次把工具调用写成纯文本（DSML 标记泄漏）且未真正执行，已停止自动纠正。请重新发起请求或手动执行工具。`,
    };
  }
  state.dsmlLeakNudges += 1;
  return { action: 'continue', reason: 'dsml-leak', nudge: DSML_LEAK_NUDGE };
}

/** 软工具需求升级状态：当前需求 id 与已连续强制升级次数 */
export interface SoftToolEscalationState {
  /** 当前挂起的软工具需求 id（需求变化或清除即复位计数） */
  requirementId: string | null;
  /** 当前需求已连续强制升级次数 */
  escalations: number;
}

/** 创建零值软工具需求升级状态 */
export function createSoftToolEscalationState(): SoftToolEscalationState {
  return { requirementId: null, escalations: 0 };
}

/** 软工具需求升级决策：不处理 / 继续强制升级 / 放弃强制（带可操作说明） */
export type SoftToolEscalationDecision =
  | { action: 'none' }
  | { action: 'force' }
  | { action: 'abandon'; message: string };

/**
 * 观测软工具需求满足情况并给出升级决策：
 * - 需求已满足：复位计数（正常推进不受防御限制）；
 * - 需求 id 变化或清除：切换计数目标并归零；
 * - 需求未满足：累计强制升级次数，达到上限即放弃强制转为收尾，防强制选择空转。
 *
 * @param state 软工具升级状态（原地更新）
 * @param observation requirementId 当前挂起需求 id（null/undefined 表示无需求）；satisfied 本轮是否已满足需求
 * @returns 升级决策
 */
export function observeSoftToolEscalation(
  state: SoftToolEscalationState,
  observation: { requirementId?: string | null; satisfied: boolean },
): SoftToolEscalationDecision {
  // 无挂起需求：清空目标并复位（清除即复位语义）
  const requirementId = observation.requirementId ?? null;
  if (requirementId === null) {
    state.requirementId = null;
    state.escalations = 0;
    return { action: 'none' };
  }

  // 需求切换：以新需求为目标重新计数
  if (state.requirementId !== requirementId) {
    state.requirementId = requirementId;
    state.escalations = 0;
  }

  // 需求已满足：正常推进，复位计数
  if (observation.satisfied) {
    state.escalations = 0;
    return { action: 'none' };
  }

  // 需求未满足：达到上限即放弃强制，防无界强制循环
  if (state.escalations >= MAX_SOFT_TOOL_ESCALATIONS) {
    state.requirementId = null;
    state.escalations = 0;
    return {
      action: 'abandon',
      message: `软工具需求「${requirementId}」连续 ${MAX_SOFT_TOOL_ESCALATIONS} 次强制引导仍未被满足，已放弃强制并正常收尾。请检查该需求的前置条件是否可达成。`,
    };
  }

  // 继续强制升级（下一轮强制选择目标工具）
  state.escalations += 1;
  return { action: 'force' };
}
