/**
 * yunaCompactionTriggers — 压缩触发策略接线（洋葱圈 Core 层）
 *
 * 职责：压缩触发阈值判定产出后的策略挂点——
 * 1. 观测（compaction_evaluated）：每次评估发射只读快照（token 占比/是否会触发/原因集）；
 * 2. 决策（compaction_decision）：机制层默认决策派发，订阅者可否决或强制压缩；
 *    无订阅者时零开销返回机制层默认判定（与既有触发行为逐位一致）。
 * 阈值判定本身仍由 compactTriggerCore/contextBandCore 承担，本模块只承载事件接线。
 */
import {
  STRATEGY_DECISION_COMPACTION,
  STRATEGY_OBSERVE_COMPACTION_EVALUATED,
  type CompactionDecisionData,
} from '../../core/strategy-events/eventTypes';
import { dispatchDecision, emitObserve } from '../../core/strategy-events/strategyEventBus';
import { emitRuntimeEvent } from './runtimeObservabilityHost';
import { recordCompactionEvaluation } from '../stats/metricsCountersCore';
import { resolveCompactBand } from './contextBandCore';
import { shouldSuppressSmallWindowCompaction } from './compactionGuardCore';
import { resolveModelCompactionThreshold } from './modelCompactionThresholdCore';
import type { CompactTriggerAction } from './compactTriggerCore';

/** 压缩触发评估入参（机制层阈值判定产物） */
export interface CompactionTriggerEvaluationInput {
  /** 机制层触发判定（none=不触发；mid-turn=轮内 step 边界；idle=空闲期） */
  trigger: CompactTriggerAction;
  /** 当前历史估算用量（token） */
  usedTokens: number;
  /** 压缩触发上限（token；非正数视为未知，按饱和处理） */
  thresholdTokens: number;
  /** 模型上下文窗口（token；用于阈值档位快照与小窗护栏判定，缺省不参与） */
  contextWindowTokens?: number;
  /** 最近一次压缩完成时刻（毫秒；用于小窗冷却护栏，非正数视为无记录） */
  lastCompactAt?: number;
  /** 当前时刻（毫秒；护栏判定基准，缺省取系统时间） */
  now?: number;
}

/** 压缩触发评估结论（订阅者覆盖生效后的最终判定） */
export interface CompactionTriggerEvaluation {
  /** 最终触发判定（被否决回落 none；none 被强制时按轮内裁剪推进） */
  trigger: CompactTriggerAction;
  /** 是否执行压缩裁剪 */
  shouldCompact: boolean;
  /** 当前 token 占窗口比例（窗口未知按饱和 1 计） */
  tokenRatio: number;
  /** 触发原因集合 */
  reasons: string[];
}

/**
 * 机制层触发原因集：band 档位（budget/summary/阈值未知）+ 触发形态（mid-turn/idle）。
 * band 档位与 contextBandCore 同口径（85%/95% 刻度），不另立第二套阈值口径。
 */
function resolveTriggerReasons(input: CompactionTriggerEvaluationInput): string[] {
  const reasons: string[] = [];
  const band = resolveCompactBand(input.usedTokens, input.thresholdTokens);
  if (band === 'summary') {
    reasons.push('band-summary');
  } else if (band === 'budget') {
    reasons.push('band-budget');
  }
  if (input.trigger !== 'none') {
    reasons.push(input.trigger);
  }
  return reasons;
}

/**
 * 压缩触发评估接线：先发射 compaction_evaluated 观测（机制层判定快照），
 * 再派发 compaction_decision（默认=阈值判定），返回覆盖生效后的最终判定。
 */
export async function evaluateCompactionTrigger(
  input: CompactionTriggerEvaluationInput,
): Promise<CompactionTriggerEvaluation> {
  // info 机制层默认决策：阈值判定命中即压缩；窗口未知按饱和比例计
  const tokenRatio =
    input.thresholdTokens > 0 ? input.usedTokens / input.thresholdTokens : 1;
  const reasons = resolveTriggerReasons(input);
  // info 阈值档位快照（调用方提供窗口时）：tier-<档位> 或统一公式回退进入原因集
  if (input.contextWindowTokens !== undefined) {
    const threshold = resolveModelCompactionThreshold(input.contextWindowTokens);
    reasons.push(threshold.tierKey ? `tier-${threshold.tierKey}` : 'threshold-fallback');
  }
  // info 小窗冷却护栏（调用方提供压缩完成时刻时）：冷却期内抑制重复触发
  const guardSuppressed =
    input.lastCompactAt !== undefined &&
    shouldSuppressSmallWindowCompaction({
      windowTokens: input.contextWindowTokens ?? 0,
      lastCompactAt: input.lastCompactAt,
      now: input.now ?? Date.now(),
    });
  if (guardSuppressed) {
    reasons.push('guard-cooldown');
  }
  // info 机制层默认决策：阈值判定命中且未被护栏抑制即压缩
  const shouldCompact = input.trigger !== 'none' && !guardSuppressed;
  // info 观测：压缩触发评估流（fire-and-forget，不阻塞判定路径）
  emitObserve(
    STRATEGY_OBSERVE_COMPACTION_EVALUATED,
    { tokenRatio, wouldTrigger: shouldCompact, reasons },
    {},
  );
  // info 运行时事件同口径登记：指标核对按事件窗口读取压缩评估次数与字段
  emitRuntimeEvent('compaction.evaluated', {
    tokenRatio,
    wouldTrigger: shouldCompact,
    reasons,
  });
  // info 计数器每次评估只加一，供指标核对与面板回读
  recordCompactionEvaluation(shouldCompact);
  // info 决策：默认判定派发，订阅者可覆盖 shouldCompact；无订阅者零开销返回默认
  const decision: CompactionDecisionData = await dispatchDecision(
    STRATEGY_DECISION_COMPACTION,
    { shouldCompact, tokenRatio, reasons },
    {},
  );
  // info 覆盖合成：否决回落 none；none 被强制时按轮内裁剪（mid-turn）推进
  const finalTrigger: CompactTriggerAction = decision.shouldCompact
    ? input.trigger !== 'none'
      ? input.trigger
      : 'mid-turn'
    : 'none';
  return { trigger: finalTrigger, shouldCompact: decision.shouldCompact, tokenRatio, reasons };
}
