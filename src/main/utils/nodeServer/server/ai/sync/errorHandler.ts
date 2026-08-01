// info 后端统一错误处理器
// info 提供 withErrorHandler 装饰器、requestId 追踪、请求耗时日志

import { Request, Response } from 'express';
import { v4 as uuidV4 } from 'uuid';
import { aiLogger } from '../../../../logger';

// info 错误码枚举
export enum SyncErrorCode {
  INTERNAL_ERROR = 'INTERNAL_ERROR',
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  NOT_FOUND = 'NOT_FOUND',
  CONFLICT = 'CONFLICT',
  STORAGE_FULL = 'STORAGE_FULL',
  EXPIRED = 'EXPIRED',
  TIMEOUT = 'TIMEOUT',
  TRANSACTION_ROLLBACK = 'TRANSACTION_ROLLBACK',
  FORBIDDEN = 'FORBIDDEN',
  RATE_LIMITED = 'RATE_LIMITED',
}

// info 自定义同步错误类
export class SyncError extends Error {
  // info 错误码
  public readonly code: SyncErrorCode;
  // info 错误详情
  public readonly details?: unknown;
  // info HTTP 状态码
  public readonly httpStatus: number;

  constructor(
    code: SyncErrorCode,
    message: string,
    options?: { details?: unknown; httpStatus?: number },
  ) {
    super(message);
    this.name = 'SyncError';
    this.code = code;
    this.details = options?.details;
    this.httpStatus = options?.httpStatus ?? 500;
  }
}

// info 校验错误类
export class ValidationError extends SyncError {
  constructor(
    // info 校验失败的错误列表
    public readonly errors: Array<{ field: string; message: string }>,
  ) {
    super(SyncErrorCode.VALIDATION_ERROR, '请求参数校验失败', {
      details: errors,
      httpStatus: 400,
    });
    this.name = 'ValidationError';
  }
}

// info 资源不存在错误
export class NotFoundError extends SyncError {
  constructor(resource: string, id?: string) {
    const message = id ? `${resource} 不存在: ${id}` : `${resource} 不存在`;
    super(SyncErrorCode.NOT_FOUND, message, { httpStatus: 404 });
    this.name = 'NotFoundError';
  }
}

// info 冲突错误
export class ConflictError extends SyncError {
  constructor(message: string, details?: unknown) {
    super(SyncErrorCode.CONFLICT, message, { details, httpStatus: 409 });
    this.name = 'ConflictError';
  }
}

// info 响应格式
interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

// info 带追踪的处理器类型
type TrackedHandler<T> = (req: Request, requestId: string) => Promise<T>;

// info 统一错误处理装饰器
// info 包装 handler 函数，自动捕获异常并返回统一格式响应
export function withErrorHandler<T>(handler: TrackedHandler<T>) {
  return async (req: Request, res: Response): Promise<void> => {
    // info 生成请求唯一标识
    const requestId = uuidV4();
    const startTime = Date.now();

    try {
      const result = await handler(req, requestId);
      const duration = Date.now() - startTime;

      // info 记录成功日志
      aiLogger.info(`[${requestId}] ${req.method} ${req.path} - ${duration}ms`);

      const response: ApiResponse<T> = {
        success: true,
        data: result,
      };
      res.json(response);
    } catch (error) {
      const duration = Date.now() - startTime;

      if (error instanceof SyncError) {
        // info 已知的业务错误
        aiLogger.warn(
          `[${requestId}] ${req.method} ${req.path} - ${duration}ms - ${error.code}: ${error.message}`,
        );

        const response: ApiResponse = {
          success: false,
          error: {
            code: error.code,
            message: error.message,
            details: error.details,
            requestId,
          },
        };
        res.json(response);
      } else {
        // info 未知错误
        const errMsg = error instanceof Error ? error.message : String(error);
        aiLogger.error(
          `[${requestId}] ${req.method} ${req.path} - ${duration}ms - INTERNAL_ERROR: ${errMsg}`,
          error,
        );

        const response: ApiResponse = {
          success: false,
          error: {
            code: SyncErrorCode.INTERNAL_ERROR,
            message: '服务器内部错误',
            requestId,
          },
        };
        res.json(response);
      }
    }
  };
}

// info 创建带超时的错误处理器
export function withTimeout<T>(
  handler: TrackedHandler<T>,
  timeoutMs: number,
): TrackedHandler<T> {
  return async (req: Request, requestId: string): Promise<T> => {
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(
          new SyncError(SyncErrorCode.TIMEOUT, `请求超时 (${timeoutMs}ms)`, {
            httpStatus: 408,
          }),
        );
      }, timeoutMs);
    });

    return Promise.race([handler(req, requestId), timeoutPromise]);
  };
}