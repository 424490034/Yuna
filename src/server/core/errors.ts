/**
 * 服务端统一错误类型
 */

/** 可直接映射为 HTTP 响应的业务错误 */
export class HttpError extends Error {
  /** HTTP 状态码 */
  readonly statusCode: number;
  /** 业务错误码 */
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * 判断是否为业务错误
 * @param error 原始异常
 * @returns 是否为 HttpError
 */
export const isHttpError = (error: unknown): error is HttpError => {
  return error instanceof HttpError;
};

/**
 * 将异常转换为可公开的错误信息
 * @param error 原始异常
 * @returns 状态码、错误码与消息
 */
export const toPublicError = (
  error: unknown,
): { statusCode: number; code: string; message: string } => {
  if (isHttpError(error)) {
    return {
      statusCode: error.statusCode,
      code: error.code,
      message: error.message,
    };
  }

  if (error instanceof Error) {
    return {
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: error.message || '服务内部错误',
    };
  }

  return {
    statusCode: 500,
    code: 'INTERNAL_ERROR',
    message: '服务内部错误',
  };
};
