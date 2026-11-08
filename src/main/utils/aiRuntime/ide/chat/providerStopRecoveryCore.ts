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

  // 无工具调用时才可能把结构标记写成纯文本；引号代码块中的示例不算泄漏
  if (!observation.hadToolCalls) {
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
