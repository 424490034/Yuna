import type { Response } from 'express';
import { isBridgeError } from './errors';
import { MDXP_ERRORS } from './mdxpProtocol';
import { MdxpError } from './mdxpTypes';

/** 权限类失败原因 */
const PERMISSION_REASONS = new Set([
  'invalid-token',
  'origin-rejected',
  'extension-rejected',
]);

/** 资源不可用失败原因 */
const UNAVAILABLE_REASONS = new Set(['engine-unavailable', 'bridge-unavailable']);

/** 限流失败原因 */
const RATE_LIMIT_REASONS = new Set(['rate-limited']);

/** 参数类失败原因 */
const INVALID_REASONS = new Set([
  'protocol',
  'invalid-url',
  'unsupported-protocol',
  'private-url',
  'media-protected',
  'media-unsupported',
  'media-limit',
  'media-invalid-request',
  'media-network',
  'media-parse',
]);

/**
 * 将桥接错误映射为 MDXP 错误
 * @param error 桥接错误
 * @returns MDXP 错误
 */
const fromBridgeError = (error: {
  reason: string;
  code: string;
  message: string;
  statusCode: number;
}): MdxpError => {
  if (PERMISSION_REASONS.has(error.reason)) {
    return new MdxpError(
      MDXP_ERRORS.permissionDenied,
      error.message,
      error.statusCode,
      { appCode: error.code, retryable: false },
    );
  }
  if (UNAVAILABLE_REASONS.has(error.reason)) {
    return new MdxpError(
      MDXP_ERRORS.resourceUnavailable,
      error.message,
      error.statusCode,
      { appCode: error.code, retryable: true },
    );
  }
  if (RATE_LIMIT_REASONS.has(error.reason)) {
    return new MdxpError(
      MDXP_ERRORS.rateLimited,
      error.message,
      error.statusCode,
      { appCode: error.code, retryable: true },
    );
  }
  if (INVALID_REASONS.has(error.reason)) {
    return new MdxpError(
      MDXP_ERRORS.invalidParams,
      error.message,
      error.statusCode,
      { appCode: error.code, retryable: false },
    );
  }
  return new MdxpError(
    MDXP_ERRORS.internal,
    error.message,
    error.statusCode >= 500 ? error.statusCode : 500,
    { appCode: error.code, retryable: false },
  );
};

/**
 * 将任意错误归一为 MDXP 错误
 * @param error 原始错误
 * @returns MDXP 错误
 */
export const toMdxpError = (error: unknown): MdxpError => {
  if (error instanceof MdxpError) {
    return error;
  }
  if (isBridgeError(error)) {
    return fromBridgeError(error);
  }
  return new MdxpError(MDXP_ERRORS.internal, '桥接服务内部错误', 500, {
    retryable: false,
  });
};

/**
 * 构造 JSON-RPC 错误响应
 * @param id 请求标识
 * @param error MDXP 错误
 * @returns 响应体
 */
export const toErrorResponse = (
  id: string | number | null | undefined,
  error: MdxpError,
): Record<string, unknown> => ({
  jsonrpc: '2.0',
  id: id ?? null,
  error: {
    code: error.code,
    message: error.message,
    ...(error.data ? { data: error.data } : {}),
  },
});

/**
 * 写入 JSON-RPC 错误响应
 * @param res 响应
 * @param id 请求标识
 * @param error 原始错误
 */
export const sendMdxpError = (
  res: Response,
  id: string | number | null | undefined,
  error: unknown,
): void => {
  if (res.headersSent) {
    return;
  }
  const mdxpError = toMdxpError(error);
  res.status(mdxpError.httpStatus).json(toErrorResponse(id, mdxpError));
};
