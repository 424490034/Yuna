/**
 * 归档失败详情解析：只认结构化 code/details，不依赖错误文案。
 */

import type {
  SessionArchiveActivity,
  SessionArchiveActivityItem,
} from '../types/sessionArchiveTypes';

/** 归档失败的结构化部分。 */
export interface SessionArchiveFailureShape {
  /** 错误码。 */
  readonly code: string;
  /** 可选详情。 */
  readonly details?: unknown;
}

/** 读取未知值上的字符串字段。 */
function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

/**
 * 读取适配层抛出的归档错误结构。
 * @param error 捕获到的异常
 * @returns 结构化 code/details；不是预期错误时为 null
 */
export function readSessionArchiveFailure(error: unknown): SessionArchiveFailureShape | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  /** 适配层包裹的远程错误优先，其次兼容直接抛出的结构化错误 */
  const record = error as Record<string, unknown>;
  const source = record.rpcError && typeof record.rpcError === 'object'
    ? record.rpcError as Record<string, unknown>
    : record;
  /** 错误码 */
  const code = text(source.code);
  return code ? { code, details: source.details } : null;
}

/** 解析一条活动。 */
function parseActivity(value: unknown): SessionArchiveActivity | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  /** 活动原始对象 */
  const record = value as Record<string, unknown>;
  /** 活动族 */
  const kind = text(record.kind);
  if (!kind) {
    return null;
  }
  /** 可选的同族工作项 */
  const items: SessionArchiveActivityItem[] = [];
  if (Array.isArray(record.items)) {
    for (const item of record.items) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      /** 单个工作项原始对象 */
      const raw = item as Record<string, unknown>;
      /** 工作项 id 或标签兜底 */
      const id = text(raw.id) ?? text(raw.label);
      if (!id) {
        continue;
      }
      /** 工作项展示名称 */
      const label = text(raw.label);
      items.push(label ? { id, label } : { id });
    }
  }
  return items.length > 0 ? { kind, items } : { kind };
}

/**
 * 从单会话活动拒绝中读取活动列表。
 * @param error 适配层抛出的错误
 * @returns 活动列表；非活动错误或格式不符时为 null
 */
export function readSessionArchiveActivities(error: unknown): readonly SessionArchiveActivity[] | null {
  /** 错误结构 */
  const failure = readSessionArchiveFailure(error);
  if (!failure || failure.code !== 'workspace/session-active') {
    return null;
  }
  if (!failure.details || typeof failure.details !== 'object') {
    return [];
  }
  /** 详情中的 activity 字段 */
  const raw = (failure.details as Record<string, unknown>).activity;
  return Array.isArray(raw)
    ? raw.flatMap((value) => {
        /** 单条解析结果 */
        const parsed = parseActivity(value);
        return parsed ? [parsed] : [];
      })
    : [];
}

/**
 * 从批量归档拒绝中读取活跃会话数量。
 * @param error 适配层抛出的错误
 * @returns 活跃会话数量；不是批量活动错误时为 null
 */
export function readBulkActiveSessionCount(error: unknown): number | null {
  /** 错误结构 */
  const failure = readSessionArchiveFailure(error);
  if (!failure || failure.code !== 'workspace/sessions-active') {
    return null;
  }
  if (!failure.details || typeof failure.details !== 'object') {
    return 0;
  }
  /** 详情中的 sessions 字段 */
  const sessions = (failure.details as Record<string, unknown>).sessions;
  return Array.isArray(sessions) ? sessions.length : 0;
}

/**
 * 读取失败的错误文案，用于确认框内异常保留提交现场。
 * @param error 捕获到的异常
 * @param fallback 兜底文案
 * @returns 展示文案
 */
export function sessionArchiveErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
