import type { BridgeFailureReason } from './types';

/** 桥接业务错误 */
export class BridgeError extends Error {
  /** HTTP 状态码 */
  readonly statusCode: number;
  /** 错误码 */
  readonly code: string;
  /** 失败原因 */
  readonly reason: BridgeFailureReason;

  constructor(
    reason: BridgeFailureReason,
    message: string,
    statusCode = 400,
    code = reason.toUpperCase().replace(/-/g, '_'),
  ) {
    super(message);
    this.name = 'BridgeError';
    this.statusCode = statusCode;
    this.code = code;
    this.reason = reason;
  }
}

/**
 * 判断是否为桥接业务错误
 * @param error 未知错误
 * @returns 是否为桥接错误
 */
export const isBridgeError = (error: unknown): error is BridgeError =>
  error instanceof BridgeError;
