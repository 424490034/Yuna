/**
 * stencilAnnotationCore — Stencil 标注纯核心
 *
 * 提供标注的增删改查、去重、合并、状态流转与有界历史。
 * 所有时间均由调用方注入，核心不读取系统时钟。
 */

import { appendAnnotationHistory } from './stencilAnnotationHistoryCore';
import {
  annotationIdentityKey,
  isStencilAnnotationStatus,
  normalizeAnnotationAuthor,
  normalizeAnnotationId,
  normalizeAnnotationNote,
  normalizeAnnotationTarget,
  normalizeAnnotationTimestamp,
} from './stencilAnnotationSchemaCore';
import {
  StencilAnnotationError,
  type ChangeStencilAnnotationStatusInput,
  type CreateStencilAnnotationInput,
  type RemoveStencilAnnotationInput,
  type StencilAnnotation,
  type StencilAnnotationState,
  type StencilAnnotationStatus,
  type UpdateStencilAnnotationInput,
} from './stencilAnnotationTypes';

export {
  boundStencilAnnotationHistory,
  clampAnnotationHistoryLimit,
  mergeStencilAnnotationStates,
} from './stencilAnnotationHistoryCore';
export {
  DEFAULT_STENCIL_ANNOTATION_HISTORY,
  HARD_STENCIL_ANNOTATION_HISTORY,
  StencilAnnotationError,
} from './stencilAnnotationTypes';
export type {
  ChangeStencilAnnotationStatusInput,
  CreateStencilAnnotationInput,
  RemoveStencilAnnotationInput,
  StencilAnnotation,
  StencilAnnotationAction,
  StencilAnnotationErrorCode,
  StencilAnnotationHistoryEntry,
  StencilAnnotationState,
  StencilAnnotationStatus,
  StencilAnnotationTarget,
  StencilAnnotationTargetKind,
  UpdateStencilAnnotationInput,
} from './stencilAnnotationTypes';

/** 创建空标注状态 */
export function createStencilAnnotationState(): StencilAnnotationState {
  return { annotations: [], history: [] };
}

/** 查询单条标注 */
export function getStencilAnnotation(state: StencilAnnotationState, id: string): StencilAnnotation | null {
  return state.annotations.find((annotation) => annotation.id === id) ?? null;
}

/** 判断状态流转是否合法 */
export function isStencilStatusTransitionAllowed(
  from: StencilAnnotationStatus,
  to: StencilAnnotationStatus,
): boolean {
  if (from === to) {
    return true;
  }
  if (from === 'open') {
    return to === 'resolved' || to === 'dismissed';
  }
  return to === 'open';
}

/** 新建标注，重复标识或重复内容时按规则处理 */
export function createStencilAnnotation(
  state: StencilAnnotationState,
  input: CreateStencilAnnotationInput,
  historyLimit?: number,
): StencilAnnotationState {
  /** 归一化标注标识 */
  const id = normalizeAnnotationId(input.id);
  /** 归一化创建者 */
  const author = normalizeAnnotationAuthor(input.author);
  /** 归一化标注内容 */
  const note = normalizeAnnotationNote(input.note);
  /** 归一化标注目标 */
  const target = normalizeAnnotationTarget(input.target);
  /** 归一化创建时间 */
  const createdAt = normalizeAnnotationTimestamp(input.createdAt, '创建时间');
  /** 生效初始状态 */
  const status = input.status === undefined ? 'open' : input.status;
  if (!isStencilAnnotationStatus(status)) {
    throw new StencilAnnotationError('invalid-annotation', `标注状态非法: ${String(status)}`);
  }
  /** 待写入标注 */
  const annotation: StencilAnnotation = { id, target, note, status, createdAt, author };
  /** 内容去重键 */
  const identity = annotationIdentityKey(annotation);
  /** 同标识已有标注 */
  const existingById = state.annotations.find((item) => item.id === id);
  if (existingById) {
    if (annotationIdentityKey(existingById) === identity) {
      return state;
    }
    throw new StencilAnnotationError('duplicate-id', `标注标识已存在: ${id}`);
  }
  if (state.annotations.some((item) => annotationIdentityKey(item) === identity)) {
    return state;
  }
  return appendAnnotationHistory(
    { annotations: [...state.annotations, annotation], history: state.history },
    { action: 'create', annotationId: id, at: createdAt, fromStatus: null, toStatus: status },
    historyLimit,
  );
}

/** 更新标注内容、创建者或目标 */
export function updateStencilAnnotation(
  state: StencilAnnotationState,
  input: UpdateStencilAnnotationInput,
  historyLimit?: number,
): StencilAnnotationState {
  /** 待更新标注下标 */
  const index = state.annotations.findIndex((item) => item.id === input.id);
  if (index < 0) {
    throw new StencilAnnotationError('not-found', `标注不存在: ${input.id}`);
  }
  /** 归一化更新时间 */
  const at = normalizeAnnotationTimestamp(input.at, '更新时间');
  /** 当前标注 */
  const current = state.annotations[index];
  /** 合并后的标注 */
  const next: StencilAnnotation = {
    ...current,
    note: input.note === undefined ? current.note : normalizeAnnotationNote(input.note),
    author: input.author === undefined ? current.author : normalizeAnnotationAuthor(input.author),
    target: input.target === undefined ? current.target : normalizeAnnotationTarget(input.target),
  };
  if (
    next.note === current.note &&
    next.author === current.author &&
    next.target.kind === current.target.kind &&
    next.target.value === current.target.value
  ) {
    return state;
  }
  /** 替换后的标注列表 */
  const annotations = [...state.annotations];
  annotations[index] = next;
  return appendAnnotationHistory(
    { annotations, history: state.history },
    { action: 'update', annotationId: current.id, at, fromStatus: null, toStatus: null },
    historyLimit,
  );
}

/** 删除标注 */
export function removeStencilAnnotation(
  state: StencilAnnotationState,
  input: RemoveStencilAnnotationInput,
  historyLimit?: number,
): StencilAnnotationState {
  /** 待删除标注 */
  const current = getStencilAnnotation(state, input.id);
  if (!current) {
    throw new StencilAnnotationError('not-found', `标注不存在: ${input.id}`);
  }
  /** 归一化删除时间 */
  const at = normalizeAnnotationTimestamp(input.at, '删除时间');
  return appendAnnotationHistory(
    { annotations: state.annotations.filter((item) => item.id !== current.id), history: state.history },
    { action: 'delete', annotationId: current.id, at, fromStatus: current.status, toStatus: null },
    historyLimit,
  );
}

/** 变更标注状态 */
export function changeStencilAnnotationStatus(
  state: StencilAnnotationState,
  input: ChangeStencilAnnotationStatusInput,
  historyLimit?: number,
): StencilAnnotationState {
  /** 待变更标注下标 */
  const index = state.annotations.findIndex((item) => item.id === input.id);
  if (index < 0) {
    throw new StencilAnnotationError('not-found', `标注不存在: ${input.id}`);
  }
  if (!isStencilAnnotationStatus(input.status)) {
    throw new StencilAnnotationError('invalid-annotation', `标注状态非法: ${String(input.status)}`);
  }
  /** 归一化状态变更时间 */
  const at = normalizeAnnotationTimestamp(input.at, '状态变更时间');
  /** 当前标注 */
  const current = state.annotations[index];
  if (current.status === input.status) {
    return state;
  }
  if (!isStencilStatusTransitionAllowed(current.status, input.status)) {
    throw new StencilAnnotationError(
      'invalid-transition',
      `状态不能从 ${current.status} 变更为 ${input.status}`,
    );
  }
  /** 替换状态后的标注列表 */
  const annotations = [...state.annotations];
  annotations[index] = { ...current, status: input.status };
  return appendAnnotationHistory(
    { annotations, history: state.history },
    { action: 'status', annotationId: current.id, at, fromStatus: current.status, toStatus: input.status },
    historyLimit,
  );
}
