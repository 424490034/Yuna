/**
 * stencilAnnotationTypes — Stencil 标注共享类型
 *
 * 只描述标注目标、标注记录、状态流转历史与状态容器。
 */

/** 标注状态 */
export type StencilAnnotationStatus = 'open' | 'resolved' | 'dismissed';

/** 标注目标类型 */
export type StencilAnnotationTargetKind = 'selector' | 'node';

/** 标注目标 */
export interface StencilAnnotationTarget {
  /** 目标类型：选择器或节点引用 */
  kind: StencilAnnotationTargetKind;
  /** 目标值 */
  value: string;
}

/** 单条标注 */
export interface StencilAnnotation {
  /** 标注唯一标识 */
  id: string;
  /** 标注目标 */
  target: StencilAnnotationTarget;
  /** 标注内容 */
  note: string;
  /** 标注状态 */
  status: StencilAnnotationStatus;
  /** 创建时间（毫秒） */
  createdAt: number;
  /** 创建者 */
  author: string;
}

/** 历史动作 */
export type StencilAnnotationAction = 'create' | 'update' | 'status' | 'delete' | 'merge';

/** 状态流转历史 */
export interface StencilAnnotationHistoryEntry {
  /** 单调递增序号 */
  sequence: number;
  /** 动作类型 */
  action: StencilAnnotationAction;
  /** 关联标注 */
  annotationId: string;
  /** 发生时间（毫秒） */
  at: number;
  /** 变更前状态 */
  fromStatus: StencilAnnotationStatus | null;
  /** 变更后状态 */
  toStatus: StencilAnnotationStatus | null;
}

/** 标注集合状态 */
export interface StencilAnnotationState {
  /** 标注列表 */
  annotations: StencilAnnotation[];
  /** 有界历史 */
  history: StencilAnnotationHistoryEntry[];
}

/** 新建标注输入 */
export interface CreateStencilAnnotationInput {
  /** 标注唯一标识 */
  id: string;
  /** 标注目标 */
  target: StencilAnnotationTarget;
  /** 标注内容 */
  note: string;
  /** 创建者 */
  author: string;
  /** 创建时间（毫秒） */
  createdAt: number;
  /** 初始状态，缺省为 open */
  status?: StencilAnnotationStatus;
}

/** 更新标注输入 */
export interface UpdateStencilAnnotationInput {
  /** 标注唯一标识 */
  id: string;
  /** 新的标注内容 */
  note?: string;
  /** 新的创建者 */
  author?: string;
  /** 新的标注目标 */
  target?: StencilAnnotationTarget;
  /** 更新发生时间（毫秒） */
  at: number;
}

/** 状态变更输入 */
export interface ChangeStencilAnnotationStatusInput {
  /** 标注唯一标识 */
  id: string;
  /** 目标状态 */
  status: StencilAnnotationStatus;
  /** 变更发生时间（毫秒） */
  at: number;
}

/** 删除标注输入 */
export interface RemoveStencilAnnotationInput {
  /** 标注唯一标识 */
  id: string;
  /** 删除发生时间（毫秒） */
  at: number;
}

/** 标注错误码 */
export type StencilAnnotationErrorCode =
  | 'invalid-annotation'
  | 'invalid-state'
  | 'duplicate-id'
  | 'not-found'
  | 'invalid-transition';

/** 标注错误 */
export class StencilAnnotationError extends Error {
  /** 错误码 */
  readonly code: StencilAnnotationErrorCode;

  /** 创建标注错误 */
  constructor(code: StencilAnnotationErrorCode, message: string) {
    super(message);
    this.name = 'StencilAnnotationError';
    this.code = code;
  }
}

/** 默认历史记录上限 */
export const DEFAULT_STENCIL_ANNOTATION_HISTORY = 100;

/** 历史记录硬上限 */
export const HARD_STENCIL_ANNOTATION_HISTORY = 500;
