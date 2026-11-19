/**
 * stencilAnnotationSchemaCore — Stencil 标注字段校验与归一化
 *
 * 负责创建时的字段归一化，以及持久化解析使用的字段读取器。
 */

import {
  StencilAnnotationError,
  type StencilAnnotation,
  type StencilAnnotationAction,
  type StencilAnnotationStatus,
  type StencilAnnotationTarget,
  type StencilAnnotationTargetKind,
} from './stencilAnnotationTypes';

/** 标注标识最大长度 */
const MAX_ANNOTATION_ID_LENGTH = 128;

/** 创建者最大长度 */
const MAX_ANNOTATION_AUTHOR_LENGTH = 128;

/** 目标值最大长度 */
const MAX_ANNOTATION_TARGET_LENGTH = 4096;

/** 标注内容最大长度 */
const MAX_ANNOTATION_NOTE_LENGTH = 8192;

/** 合法标注状态 */
const ANNOTATION_STATUSES: readonly StencilAnnotationStatus[] = ['open', 'resolved', 'dismissed'];

/** 合法目标类型 */
const TARGET_KINDS: readonly StencilAnnotationTargetKind[] = ['selector', 'node'];

/** 合法历史动作 */
const ACTIONS: readonly StencilAnnotationAction[] = ['create', 'update', 'status', 'delete', 'merge'];

/** 标注标识格式 */
const ANNOTATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

/** 判断文本是否含禁止的控制字符 */
export function hasForbiddenControlCharacter(value: string, allowMultiline: boolean): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (allowMultiline && (code === 0x0a || code === 0x0d)) {
      continue;
    }
    if (code === 0x09) {
      continue;
    }
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      return true;
    }
  }
  return false;
}

/** 判断标注状态是否合法 */
export function isStencilAnnotationStatus(value: unknown): value is StencilAnnotationStatus {
  return typeof value === 'string' && (ANNOTATION_STATUSES as readonly string[]).includes(value);
}

/** 判断目标类型是否合法 */
export function isAnnotationTargetKind(value: unknown): value is StencilAnnotationTargetKind {
  return typeof value === 'string' && (TARGET_KINDS as readonly string[]).includes(value);
}

/** 判断历史动作是否合法 */
export function isAnnotationAction(value: unknown): value is StencilAnnotationAction {
  return typeof value === 'string' && (ACTIONS as readonly string[]).includes(value);
}

/** 判断时间戳是否合法 */
export function isAnnotationTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** 归一化单行文本 */
export function normalizeSingleLine(value: string, maxLength: number, field: string): string {
  /** 去首尾空白的文本 */
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length === 0) {
    throw new StencilAnnotationError('invalid-annotation', `${field}不能为空`);
  }
  if (trimmed.length > maxLength) {
    throw new StencilAnnotationError('invalid-annotation', `${field}超过长度上限`);
  }
  if (hasForbiddenControlCharacter(trimmed, false)) {
    throw new StencilAnnotationError('invalid-annotation', `${field}包含非法字符`);
  }
  return trimmed;
}

/** 归一化标注标识 */
export function normalizeAnnotationId(value: string): string {
  /** 归一化后的标识 */
  const trimmed = normalizeSingleLine(value, MAX_ANNOTATION_ID_LENGTH, '标注标识');
  if (!ANNOTATION_ID_PATTERN.test(trimmed)) {
    throw new StencilAnnotationError('invalid-annotation', `标注标识格式非法: ${trimmed}`);
  }
  return trimmed;
}

/** 归一化创建者 */
export function normalizeAnnotationAuthor(value: string): string {
  return normalizeSingleLine(value, MAX_ANNOTATION_AUTHOR_LENGTH, '创建者');
}

/** 归一化标注内容 */
export function normalizeAnnotationNote(value: string): string {
  /** 去首尾空白的标注内容 */
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length === 0) {
    throw new StencilAnnotationError('invalid-annotation', '标注内容不能为空');
  }
  if (trimmed.length > MAX_ANNOTATION_NOTE_LENGTH) {
    throw new StencilAnnotationError('invalid-annotation', '标注内容超过长度上限');
  }
  if (hasForbiddenControlCharacter(trimmed, true)) {
    throw new StencilAnnotationError('invalid-annotation', '标注内容包含非法字符');
  }
  return trimmed;
}

/** 归一化目标 */
export function normalizeAnnotationTarget(target: StencilAnnotationTarget): StencilAnnotationTarget {
  if (!target || !isAnnotationTargetKind(target.kind)) {
    throw new StencilAnnotationError('invalid-annotation', '标注目标类型非法');
  }
  return {
    kind: target.kind,
    value: normalizeSingleLine(target.value, MAX_ANNOTATION_TARGET_LENGTH, '标注目标'),
  };
}

/** 归一化时间戳 */
export function normalizeAnnotationTimestamp(value: number, field: string): number {
  if (!isAnnotationTimestamp(value)) {
    throw new StencilAnnotationError('invalid-annotation', `${field}必须是非负安全整数`);
  }
  return value;
}

/** 计算标注去重键 */
export function annotationIdentityKey(annotation: StencilAnnotation): string {
  return [annotation.target.kind, annotation.target.value, annotation.note, annotation.author].join('\u0000');
}

/** 读取合法单行字符串 */
function readSingleLine(raw: unknown, maxLength: number): string | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  if (raw.length > maxLength || hasForbiddenControlCharacter(raw, false)) {
    return null;
  }
  return raw;
}

/** 读取合法多行字符串 */
function readMultiline(raw: unknown, maxLength: number): string | null {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  if (raw.length > maxLength || hasForbiddenControlCharacter(raw, true)) {
    return null;
  }
  return raw;
}

/** 读取标注标识字段 */
export function readAnnotationIdField(raw: unknown): string | null {
  /** 单行文本读取结果 */
  const value = readSingleLine(raw, MAX_ANNOTATION_ID_LENGTH);
  if (!value || !ANNOTATION_ID_PATTERN.test(value)) {
    return null;
  }
  return value;
}

/** 读取创建者字段 */
export function readAnnotationAuthorField(raw: unknown): string | null {
  return readSingleLine(raw, MAX_ANNOTATION_AUTHOR_LENGTH);
}

/** 读取标注内容字段 */
export function readAnnotationNoteField(raw: unknown): string | null {
  return readMultiline(raw, MAX_ANNOTATION_NOTE_LENGTH);
}

/** 读取标注目标值字段 */
export function readAnnotationTargetValueField(raw: unknown): string | null {
  return readSingleLine(raw, MAX_ANNOTATION_TARGET_LENGTH);
}

/** 读取历史关联标注字段 */
export function readAnnotationHistoryIdField(raw: unknown): string | null {
  return readSingleLine(raw, MAX_ANNOTATION_ID_LENGTH);
}
