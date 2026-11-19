/**
 * stencilAnnotationParseCore — Stencil 标注持久化结构解析
 *
 * 严格校验标注、历史与状态容器，非法数据返回 null 交由调用方回退。
 */

import {
  annotationIdentityKey,
  isAnnotationAction,
  isAnnotationTargetKind,
  isAnnotationTimestamp,
  isStencilAnnotationStatus,
  readAnnotationAuthorField,
  readAnnotationHistoryIdField,
  readAnnotationIdField,
  readAnnotationNoteField,
  readAnnotationTargetValueField,
} from './stencilAnnotationSchemaCore';
import type {
  StencilAnnotation,
  StencilAnnotationHistoryEntry,
  StencilAnnotationState,
  StencilAnnotationTarget,
} from './stencilAnnotationTypes';

/** 解析标注目标 */
function parseTarget(raw: unknown): StencilAnnotationTarget | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始目标字段 */
  const value = raw as Record<string, unknown>;
  if (!isAnnotationTargetKind(value.kind)) {
    return null;
  }
  /** 校验后的目标值 */
  const targetValue = readAnnotationTargetValueField(value.value);
  if (!targetValue) {
    return null;
  }
  return { kind: value.kind, value: targetValue };
}

/** 解析单条标注 */
export function parseStencilAnnotation(raw: unknown): StencilAnnotation | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始标注字段 */
  const value = raw as Record<string, unknown>;
  /** 校验后的标注标识 */
  const id = readAnnotationIdField(value.id);
  /** 校验后的创建者 */
  const author = readAnnotationAuthorField(value.author);
  /** 校验后的标注内容 */
  const note = readAnnotationNoteField(value.note);
  /** 校验后的标注目标 */
  const target = parseTarget(value.target);
  if (!id || !author || !note || !target) {
    return null;
  }
  if (!isStencilAnnotationStatus(value.status) || !isAnnotationTimestamp(value.createdAt)) {
    return null;
  }
  return { id, target, note, status: value.status, createdAt: value.createdAt, author };
}

/** 解析历史记录 */
export function parseStencilAnnotationHistoryEntry(raw: unknown): StencilAnnotationHistoryEntry | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始历史字段 */
  const value = raw as Record<string, unknown>;
  /** 校验后的关联标注 */
  const annotationId = readAnnotationHistoryIdField(value.annotationId);
  if (!annotationId || !isAnnotationAction(value.action) || !isAnnotationTimestamp(value.at)) {
    return null;
  }
  if (!Number.isSafeInteger(value.sequence) || (value.sequence as number) < 1) {
    return null;
  }
  if (value.fromStatus !== null && !isStencilAnnotationStatus(value.fromStatus)) {
    return null;
  }
  if (value.toStatus !== null && !isStencilAnnotationStatus(value.toStatus)) {
    return null;
  }
  return {
    sequence: value.sequence as number,
    action: value.action,
    annotationId,
    at: value.at,
    fromStatus: value.fromStatus,
    toStatus: value.toStatus,
  };
}

/** 解析完整标注状态，并按内容去重 */
export function parseStencilAnnotationState(raw: unknown): StencilAnnotationState | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  /** 原始状态字段 */
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value.annotations) || !Array.isArray(value.history)) {
    return null;
  }
  /** 校验后的标注列表 */
  const annotations: StencilAnnotation[] = [];
  /** 已占用标识集合 */
  const ids = new Set<string>();
  /** 已占用内容去重集合 */
  const identities = new Set<string>();
  for (const item of value.annotations) {
    /** 单条解析结果 */
    const annotation = parseStencilAnnotation(item);
    if (!annotation || ids.has(annotation.id)) {
      return null;
    }
    ids.add(annotation.id);
    /** 当前内容去重键 */
    const identity = annotationIdentityKey(annotation);
    if (identities.has(identity)) {
      continue;
    }
    identities.add(identity);
    annotations.push(annotation);
  }
  /** 校验后的历史列表 */
  const history: StencilAnnotationHistoryEntry[] = [];
  /** 上一条历史序号 */
  let previousSequence = 0;
  for (const item of value.history) {
    /** 单条历史解析结果 */
    const entry = parseStencilAnnotationHistoryEntry(item);
    if (!entry || entry.sequence <= previousSequence) {
      return null;
    }
    previousSequence = entry.sequence;
    history.push(entry);
  }
  return { annotations, history };
}
