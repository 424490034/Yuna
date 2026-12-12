/**
 * reasoningRefusalTurnCore — 推理抽取拒答的回合级三段式编排纯核心。
 *
 * 把 provider 结束明细里的 `reasoning_extraction` 分类收敛为一次有界恢复决策：
 * 1. resample：首次拒答，同模型重采样一次（仅在本轮尚无可见产出时重放，避免重复展示）；
 * 2. lower-effort：再拒且无可用回退时，给出仅下一次首请求生效的降档意图（真正降档由请求层门确认）；
 * 3. terminal：仍拒则停止重试，返回带「本地交接新会话继续」的终态提示。
 *
 * 已有可见产出的拒答直接收终态：重放整轮会重复输出，改为保留 partial 交用户处理。
 */

import {
  isReasoningExtractionStop,
  type ProviderStopDetails,
} from '../../core/providerStopDetailsCore';
import {
  buildReasoningRefusalTerminalMessage,
  planReasoningRefusalStage,
  REASONING_REFUSAL_FLOOR_EFFORT,
  type ReasoningRefusalRecoveryState,
  type ReasoningRefusalStage,
} from './reasoningRefusalRecoveryCore';

/** 回合级恢复决策输入 */
export interface ReasoningRefusalTurnInput {
  /** provider 结束明细（含 category） */
  stopDetails?: ProviderStopDetails;
  /** 当前模型键（provider/id） */
  modelKey: string;
  /** 配置的回退链是否能接管当前模型 */
  hasFallback: boolean;
  /** 本轮是否已产出可见内容（正文或工具调用） */
  hasVisibleOutput: boolean;
  /** 跨尝试恢复状态（首轮缺省） */
  state?: ReasoningRefusalRecoveryState;
  /** 该模型支持的最低思考档（缺省用本仓最低档） */
  floorEffort?: string;
  /** 当前思考档（已解析的实际档位；缺省视为未知，交由请求层校验） */
  currentEffort?: string;
  /** 当前是否启用思考（缺省视为启用） */
  reasoningEnabled?: boolean;
}

/** 回合级恢复决策 */
export interface ReasoningRefusalTurnDecision {
  /** 是否为本恢复链处理的推理抽取拒答 */
  matched: boolean;
  /** 是否应再发一次尝试 */
  retry: boolean;
  /** 恢复阶段 */
  stage: ReasoningRefusalStage;
  /** 仅下一次首请求生效的降档意图（lower-effort 时给出） */
  firstRequestEffort?: { model: string; effort: string };
  /** 终态提示（terminal 且匹配时给出，含本地交接建议） */
  terminalMessage?: string;
  /** 更新后的恢复状态 */
  state: ReasoningRefusalRecoveryState;
}

/**
 * 决定推理抽取拒答的下一步回合动作。
 * @param input 结束明细与回合上下文
 * @returns 回合级恢复决策
 */
export function decideReasoningRefusalTurn(
  input: ReasoningRefusalTurnInput,
): ReasoningRefusalTurnDecision {
  const state = input.state ?? { loweredEffort: false };
  // info 非推理抽取拒答不进入本恢复链
  if (!isReasoningExtractionStop(input.stopDetails)) {
    return { matched: false, retry: false, stage: 'terminal', state };
  }
  const explanation = input.stopDetails?.explanation ?? '';
  // info 已有可见产出不得重放：直接终态本地交接，避免重复展示
  if (input.hasVisibleOutput) {
    return {
      matched: true,
      retry: false,
      stage: 'terminal',
      terminalMessage: buildReasoningRefusalTerminalMessage(explanation),
      state,
    };
  }
  const staged = planReasoningRefusalStage(state, {
    modelKey: input.modelKey,
    hasFallback: input.hasFallback,
  });
  if (staged.stage === 'resample') {
    return { matched: true, retry: true, stage: 'resample', state: staged.state };
  }
  if (staged.stage === 'lower-effort') {
    const floorEffort = input.floorEffort ?? REASONING_REFUSAL_FLOOR_EFFORT;
    // info 降档门：思考已关闭或当前档位已在下限时无降档空间，收敛终态不再重试
    if (input.reasoningEnabled === false || input.currentEffort === floorEffort) {
      return {
        matched: true,
        retry: false,
        stage: 'terminal',
        terminalMessage: buildReasoningRefusalTerminalMessage(explanation),
        state: { ...state },
      };
    }
    return {
      matched: true,
      retry: true,
      stage: 'lower-effort',
      firstRequestEffort: { model: input.modelKey, effort: floorEffort },
      state: staged.state,
    };
  }
  return {
    matched: true,
    retry: false,
    stage: 'terminal',
    terminalMessage: buildReasoningRefusalTerminalMessage(explanation),
    state: staged.state,
  };
}
