import { HttpError } from '../errors';
import type { MediaFailureReason, MediaTaskStatus } from './types';

/** 媒体业务错误 */
export class MediaError extends HttpError {
  /** 失败原因 */
  readonly reason?: MediaFailureReason;

  /**
   * 创建媒体业务错误
   * @param statusCode HTTP 状态码
   * @param code 业务错误码
   * @param message 错误信息
   * @param reason 失败原因
   */
  constructor(
    statusCode: number,
    code: string,
    message: string,
    reason?: MediaFailureReason,
  ) {
    super(statusCode, code, message);
    this.name = 'MediaError';
    this.reason = reason;
  }
}

/**
 * 判断是否为媒体业务错误
 * @param error 原始异常
 * @returns 是否为媒体业务错误
 */
export const isMediaError = (error: unknown): error is MediaError =>
  error instanceof MediaError;

/**
 * 将未知异常转换为媒体业务错误
 * @param error 原始异常
 * @param fallbackMessage 兜底信息
 * @param reason 兜底失败原因
 * @returns 媒体业务错误
 */
export const toMediaError = (
  error: unknown,
  fallbackMessage: string,
  reason: MediaFailureReason,
): MediaError => {
  if (isMediaError(error)) {
    return error;
  }
  if (error instanceof HttpError) {
    return new MediaError(
      error.statusCode,
      error.code,
      error.message,
      reason,
    );
  }
  return new MediaError(
    500,
    'MEDIA_INTERNAL',
    error instanceof Error ? error.message : fallbackMessage,
    reason,
  );
};

/**
 * 判断任务是否已结束
 * @param status 任务状态
 * @returns 是否已结束
 */
export const isTerminalStatus = (status: MediaTaskStatus): boolean =>
  status === 'completed' || status === 'failed' || status === 'cancelled';

/**
 * 判断任务是否允许暂停
 * @param status 任务状态
 * @returns 是否允许暂停
 */
export const canPauseStatus = (status: MediaTaskStatus): boolean =>
  status === 'queued' || status === 'downloading';

/**
 * 判断任务是否允许恢复
 * @param status 任务状态
 * @returns 是否允许恢复
 */
export const canResumeStatus = (status: MediaTaskStatus): boolean =>
  status === 'paused';

/**
 * 判断任务是否允许重试
 * @param status 任务状态
 * @returns 是否允许重试
 */
export const canRetryStatus = (status: MediaTaskStatus): boolean =>
  status === 'failed' || status === 'cancelled';
