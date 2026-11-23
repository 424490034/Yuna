import {
  assertSafeDownloadUrl,
  type HostResolver,
} from '../../downloadBridge/urlPolicy';
import { isBridgeError } from '../../downloadBridge/errors';
import {
  parseContentLength,
  parseContentRangeTotal,
  resolveSourceFilename,
} from './urlPreflightHeaders';
import { UrlPreflightError } from './urlPreflightTypes';
import type { UrlProbeResult } from './urlPreflightTypes';

/** 默认预检超时 */
export const DEFAULT_TIMEOUT_MS = 8_000;

/** 默认最大重定向次数 */
export const DEFAULT_MAX_REDIRECTS = 5;

/** 需要跟随的重定向状态码 */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** 预检请求 User-Agent */
const PREFLIGHT_USER_AGENT = 'YunaPreflight/1.0';

/** 请求选项 */
export interface PreflightRequestOptions {
  /** 自定义请求函数 */
  fetcher: typeof fetch;
  /** 单次请求超时 */
  timeoutMs: number;
  /** 最大重定向次数 */
  maxRedirects: number;
  /** 主机解析函数 */
  resolveHost?: HostResolver;
}

/** 单次请求结果 */
export interface RequestResult {
  /** 响应对象 */
  response: Response;
  /** 最终地址 */
  finalUrl: string;
}

/**
 * 在超时后中止请求
 * @param promise 请求 Promise
 * @param timeoutMs 超时时间
 * @param controller 中止控制器
 * @returns 请求结果
 */
const withTimeout = async <T>(
  promise: Promise<T>,
  timeoutMs: number,
  controller: AbortController,
): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new UrlPreflightError('REQUEST_TIMEOUT', '预检请求超时'));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
};

/**
 * 释放响应体，避免回退请求产生下载
 * @param response 响应对象
 */
export const cancelBody = (response: Response): void => {
  void response.body?.cancel().catch(() => undefined);
};

/**
 * 将未知异常转换为预检错误
 * @param error 原始异常
 * @param fallbackCode 兜底错误码
 * @returns 预检错误
 */
export const toPreflightError = (
  error: unknown,
  fallbackCode: string,
): UrlPreflightError => {
  if (error instanceof UrlPreflightError) {
    return error;
  }
  if (isBridgeError(error)) {
    const blocked = error.reason === 'private-url' || error.statusCode === 403;
    return new UrlPreflightError(error.code, error.message, blocked);
  }
  return new UrlPreflightError(
    fallbackCode,
    error instanceof Error ? error.message : '预检请求失败',
  );
};

/**
 * 跟随重定向并返回最终响应
 * @param rawUrl 原始地址
 * @param method 请求方法
 * @param headers 附加请求头
 * @param options 请求选项
 * @returns 最终响应
 */
export const requestFollowingRedirects = async (
  rawUrl: string,
  method: 'HEAD' | 'GET',
  headers: Record<string, string>,
  options: PreflightRequestOptions,
): Promise<RequestResult> => {
  let current = rawUrl;
  const deadline = Date.now() + options.timeoutMs;
  const remaining = (): number => Math.max(1, deadline - Date.now());
  for (let hop = 0; hop <= options.maxRedirects; hop += 1) {
    const controller = new AbortController();
    const safe = await withTimeout(
      assertSafeDownloadUrl(current, {
        resolveHost: options.resolveHost,
      }),
      remaining(),
      controller,
    );
    const response = await withTimeout(
      options.fetcher(safe.toString(), {
        method,
        headers: {
          'user-agent': PREFLIGHT_USER_AGENT,
          ...headers,
        },
        redirect: 'manual',
        signal: controller.signal,
      }),
      remaining(),
      controller,
    );
    if (!REDIRECT_STATUSES.has(response.status)) {
      return { response, finalUrl: safe.toString() };
    }
    const location = response.headers.get('location');
    cancelBody(response);
    if (!location) {
      return { response, finalUrl: safe.toString() };
    }
    current = new URL(location, safe).toString();
  }
  throw new UrlPreflightError('TOO_MANY_REDIRECTS', '重定向次数过多');
};

/**
 * 从响应构建探测信息
 * @param method 请求方式
 * @param result 请求结果
 * @returns 探测信息
 */
export const buildProbeResult = (
  method: 'head' | 'range',
  result: RequestResult,
): UrlProbeResult => {
  const { response, finalUrl } = result;
  const contentLength =
    parseContentLength(response.headers) ??
    parseContentRangeTotal(response.headers.get('content-range'));
  const contentType = response.headers.get('content-type') ?? undefined;
  const sourceFilename = resolveSourceFilename(
    finalUrl,
    response.headers.get('content-disposition'),
  );
  return {
    status: 'ok',
    method,
    finalUrl,
    contentLength,
    contentType,
    sourceFilename,
  };
};
