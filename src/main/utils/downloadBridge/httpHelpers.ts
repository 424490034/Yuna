import type { Request, Response } from 'express';
import { BridgeError, isBridgeError } from './errors';
import { isExtensionOrigin, isValidHostHeader } from './security';
import type { BridgeBrowser } from './types';

/** 浏览器类型集合 */
const BROWSERS: BridgeBrowser[] = ['chromium', 'edge', 'firefox'];

/**
 * 断言对象类型
 * @param value 未知值
 * @returns 对象记录
 */
export const asRecord = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BridgeError('protocol', '请求体格式不合法', 400);
  }
  return value as Record<string, unknown>;
};

/**
 * 读取字符串字段
 * @param record 对象
 * @param key 字段名
 * @returns 字符串或 undefined
 */
export const readString = (
  record: Record<string, unknown>,
  key: string,
): string | undefined =>
  typeof record[key] === 'string' ? (record[key] as string) : undefined;

/**
 * 读取浏览器类型
 * @param value 原始值
 * @returns 浏览器类型
 */
export const readBrowser = (value: unknown): BridgeBrowser => {
  if (typeof value === 'string' && BROWSERS.includes(value as BridgeBrowser)) {
    return value as BridgeBrowser;
  }
  throw new BridgeError('protocol', '浏览器类型不合法', 400);
};

/**
 * 提取 Bearer 令牌
 * @param req 请求
 * @returns 令牌明文
 */
export const readBearerToken = (req: Request): string => {
  const header = req.get('authorization') ?? '';
  const matched = /^Bearer ([A-Za-z0-9_-]{20,128})$/.exec(header.trim());
  if (!matched) {
    throw new BridgeError('invalid-token', '缺少有效访问令牌', 401);
  }
  return matched[1];
};

/**
 * 校验不存在查询串令牌
 * @param req 请求
 */
export const assertNoQueryToken = (req: Request): void => {
  if (req.query.token || req.query.access_token || req.query.authorization) {
    throw new BridgeError('invalid-token', '令牌不允许放在查询串中', 400);
  }
};

/**
 * 写入扩展来源 CORS 头
 * @param req 请求
 * @param res 响应
 * @param allowMissingOrigin 是否允许缺失来源
 * @returns 是否允许继续
 */
export const applyCors = (
  req: Request,
  res: Response,
  allowMissingOrigin = false,
): boolean => {
  const origin = req.get('origin');
  if (!origin) {
    return allowMissingOrigin;
  }
  if (!isExtensionOrigin(origin)) {
    return false;
  }
  res.set('Access-Control-Allow-Origin', origin);
  res.set('Vary', 'Origin');
  res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.set(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, X-Yuna-Bridge',
  );
  res.set('Access-Control-Max-Age', '600');
  return true;
};

/**
 * 创建 Host 与缓存头中间件
 * @param getPort 获取监听端口
 * @returns Express 中间件
 */
export const createGuardMiddleware =
  (getPort: () => number | null) =>
  (req: Request, res: Response, next: () => void): void => {
    const port = getPort();
    if (port === null || !isValidHostHeader(req.headers.host, port)) {
      res.status(403).json({
        error: { code: 'HOST_REJECTED', message: 'Host 校验失败' },
      });
      return;
    }
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  };

/**
 * 统一错误响应
 * @param res 响应
 * @param error 错误
 */
export const sendBridgeError = (res: Response, error: unknown): void => {
  if (res.headersSent) {
    return;
  }
  if (isBridgeError(error)) {
    res.status(error.statusCode).json({
      error: { code: error.code, message: error.message, reason: error.reason },
    });
    return;
  }
  console.error('[DownloadBridge] 请求处理失败:', {
    name: error instanceof Error ? error.name : 'unknown',
    code: (error as { code?: string })?.code ?? 'unexpected',
  });
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: '桥接服务内部错误' },
  });
};
