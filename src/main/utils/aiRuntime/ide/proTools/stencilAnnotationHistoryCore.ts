/**
 * stencilAnnotationHistoryCore — Stencil 标注历史与集合合并
 *
 * 负责历史追加、边界裁剪与两个标注集合的去重合并。
 */

import { parseStencilAnnotationState } from './stencilAnnotationParseCore';
import {
  annotationIdentityKey,
  normalizeAnnotationTimestamp,
} from './stencilAnnotationSchemaCore';
import {
  DEFAULT_STENCIL_ANNOTATION_HISTORY,
  HARD_STENCIL_ANNOTATION_HISTORY,
  StencilAnnotationError,
  type StencilAnnotationAction,
  type StencilAnnotationHistoryEntry,
  type StencilAnnotationState,
  type StencilAnnotationStatus,
} from './stencilAnnotationTypes';

/** 历史草稿 */
export interface StencilAnnotationHistoryDraft {
  /** 动作类型 */
  action: StencilAnnotationAction;
  /** 关联标注 */
  annotationId: string;
  /** 发生时间 */
  at: number;
  /** 变更前状态 */
  fromStatus: StencilAnnotationStatus | null;
  /** 变更后状态 */
  toStatus: StencilAnnotationStatus | null;
}

/** 收敛历史上限 */
export function clampAnnotationHistoryLimit(value?: number): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_STENCIL_ANNOTATION_HISTORY;
  }
  return Math.min(HARD_STENCIL_ANNOTATION_HISTORY, Math.max(1, Math.floor(value)));
}

/** 裁剪历史到指定上限 */
export function boundStencilAnnotationHistory(
  state: StencilAnnotationState,
  limit?: number,
): StencilAnnotationState {
  /** 生效历史上限 */
  const maxHistory = clampAnnotationHistoryLimit(limit);
  if (state.history.length <= maxHistory) {
    return state;
  }
  return { annotations: state.annotations, history: state.history.slice(state.history.length - maxHistory) };
}

/** 追加一条历史并裁剪 */
export function appendAnnotationHistory(
  state: StencilAnnotationState,
  draft: StencilAnnotationHistoryDraft,
  limit?: number,
): StencilAnnotationState {
  /** 上一条历史 */
  const previous = state.history[state.history.length - 1];
  /** 待追加历史 */
  const entry: StencilAnnotationHistoryEntry = {
    sequence: previous ? previous.sequence + 1 : 1,
    action: draft.action,
    annotationId: draft.annotationId,
    at: draft.at,
    fromStatus: draft.fromStatus,
    toStatus: draft.toStatus,
  };
  return boundStencilAnnotationHistory(
    { annotations: state.annotations, history: [...state.history, entry] },
    limit,
  );
}

/** 合并标注集合，按标识与内容去重 */
export function mergeStencilAnnotationStates(
  base: StencilAnnotationState,
  incoming: StencilAnnotationState,
  at: number,
  limit?: number,
): StencilAnnotationState {
  /** 校验后的基础状态 */
  const validatedBase = parseStencilAnnotationState(base);
  /** 校验后的合并来源状态 */
  const validatedIncoming = parseStencilAnnotationState(incoming);
  if (!validatedBase || !validatedIncoming) {
    throw new StencilAnnotationError('invalid-state', '合并的标注状态结构非法');
  }
  /** 归一化合并时间 */
  const timestamp = normalizeAnnotationTimestamp(at, '合并时间');
  /** 合并结果标注列表 */
  const annotations = [...validatedBase.annotations];
  /** 已占用标识集合 */
  const ids = new Set(annotations.map((item) => item.id));
  /** 已占用内容去重集合 */
  const identities = new Set(annotations.map((item) => annotationIdentityKey(item)));
  /** 逐步累积的合并状态 */
  let merged: StencilAnnotationState = { annotations, history: validatedBase.history };
  for (const annotation of validatedIncoming.annotations) {
    /** 来源标注内容去重键 */
    const identity = annotationIdentityKey(annotation);
    if (ids.has(annotation.id) || identities.has(identity)) {
      continue;
    }
    ids.add(annotation.id);
    identities.add(identity);
    merged = appendAnnotationHistory(
      { annotations: [...merged.annotations, annotation], history: merged.history },
      { action: 'merge', annotationId: annotation.id, at: timestamp, fromStatus: null, toStatus: annotation.status },
      limit,
    );
  }
  return boundStencilAnnotationHistory(merged, limit);
}
