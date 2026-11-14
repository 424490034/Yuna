/**
 * toolResultPersistenceDecisionCore — 工具结果落盘决策类型与基础字段（洋葱圈 Core 层）
 * 职责：统一落盘动作、命中/跳过原因与节省账目字段，供持久化编排层与观测读取。
 */

import { EXEMPT_MAX_CHARS, type ToolResultShapeKind } from './toolResultShapeCore';
import { MIN_SAVED_TOKENS } from './toolResultSavingsGateCore';

/** 落盘决策动作 */
export type ToolResultRetentionAction =
  | 'exempt-whole'
  | 'unchanged'
  | 'below-threshold'
  | 'no-call-id'
  | 'gate-skip'
  | 'persisted'
  | 'persist-failed';

/** 落盘决策（命中/跳过原因可观测） */
export interface ToolResultRetentionDecision {
  shape: ToolResultShapeKind;
  action: ToolResultRetentionAction;
  reason: string;
  exemptEligible: boolean;
  exempt: boolean;
  originalChars: number;
  resultChars: number;
  savedChars: number;
  savedTokens: number;
  minSavedTokens: number;
  exemptMaxChars: number;
  retention: 'none' | 'plain' | 'structured';
}

/** 构造基础决策字段 */
export function buildBaseDecision(input: {
  shape: ToolResultShapeKind;
  exemptEligible: boolean;
  exempt: boolean;
  originalChars: number;
}): Pick<
  ToolResultRetentionDecision,
  'shape' | 'exemptEligible' | 'exempt' | 'originalChars' | 'minSavedTokens' | 'exemptMaxChars'
> {
  return {
    shape: input.shape,
    exemptEligible: input.exemptEligible,
    exempt: input.exempt,
    originalChars: input.originalChars,
    minSavedTokens: MIN_SAVED_TOKENS,
    exemptMaxChars: EXEMPT_MAX_CHARS,
  };
}
