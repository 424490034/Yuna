/**
 * usageErrorCore — 侧调用用量错误信息归一化（纯函数）
 *
 * 口径：
 * - 仅失败时产出错误字段，成功（无错误/空消息）返回 undefined，不改变既有事件形状；
 * - 错误消息有界截断，避免 provider 长响应体撑爆用量账本；
 * - 状态码与错误码有则保留，便于按 provider 状态排查与成本核对。
 */

import {
  extractErrorMessage,
  extractErrorStatus,
} from '../../core/llmErrorClassifyCore';

/** 错误消息截断上限（字符；超出追加省略号） */
export const USAGE_ERROR_MESSAGE_MAX_CHARS = 500;

/** 错误码截断上限（字符；超出追加省略号） */
export const USAGE_ERROR_CODE_MAX_CHARS = 120;

/** 用量记录上的可选错误字段 */
export interface UsageErrorFields {
  /** provider 错误消息（已截断） */
  errorMessage: string;
  /** provider HTTP 状态码（有则保留） */
  errorStatus?: number;
  /** provider 错误码（有则保留） */
  errorCode?: string;
}

/** 提取错误消息（兼容 Error / 字符串 / 带 message 的普通对象抛值） */
function extractMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>;
    if (typeof record.message === 'string') {
      return record.message;
    }
  }
  return extractErrorMessage(error);
}

/** 有界截断（超长追加省略号） */
function truncateText(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}…`;
}

/** 提取状态码（兼容 Error 实例的 status/statusCode 与普通对象抛值） */
function extractStatus(error: unknown): number | undefined {
  const fromError = extractErrorStatus(error);
  if (fromError !== undefined) {
    return fromError;
  }
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const record = error as Record<string, unknown>;
  const raw = record.status ?? record.statusCode;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
}

/** 提取错误码（字符串或数字；空值忽略） */
function extractCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const record = error as Record<string, unknown>;
  const raw = record.code ?? record.errorCode;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed ? truncateText(trimmed, USAGE_ERROR_CODE_MAX_CHARS) : undefined;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(raw);
  }
  return undefined;
}

/**
 * 把任意失败错误归一化为用量记录错误字段
 *
 * @param error 捕获到的错误（成功场景传 undefined/null）
 * @returns 错误字段；无错误或无有效消息时返回 undefined
 */
export function buildUsageErrorFields(
  error: unknown,
): UsageErrorFields | undefined {
  if (error == null) {
    return undefined;
  }
  const message = extractMessage(error).trim();
  if (!message) {
    return undefined;
  }
  const status = extractStatus(error);
  const code = extractCode(error);
  return {
    errorMessage: truncateText(message, USAGE_ERROR_MESSAGE_MAX_CHARS),
    ...(status !== undefined ? { errorStatus: status } : {}),
    ...(code !== undefined ? { errorCode: code } : {}),
  };
}
