import { isPrivateHostname } from '../../downloadBridge/urlPolicy';
import type { HostResolver } from '../../downloadBridge/urlPolicy';
import { UrlPreflightError } from './urlPreflightTypes';
import type { UrlProbeResult } from './urlPreflightTypes';
import {
  DEFAULT_MAX_REDIRECTS,
  DEFAULT_TIMEOUT_MS,
  buildProbeResult,
  cancelBody,
  requestFollowingRedirects,
  toPreflightError,
} from './urlPreflightRequest';

/** 地址探测选项 */
export interface ProbeUrlOptions {
  /** 自定义请求函数，便于测试注入 */
  fetcher?: typeof fetch;
  /** 单次请求超时 */
  timeoutMs?: number;
  /** 最大重定向次数 */
  maxRedirects?: number;
  /** 主机解析函数 */
  resolveHost?: HostResolver;
}

/**
 * 生成降级结果
 * @param status 状态
 * @param message 说明
 * @param code 错误码
 * @returns 探测结果
 */
const fallbackResult = (
  status: 'unknown' | 'blocked',
  message: string,
  code: string,
): UrlProbeResult => ({
  status,
  method: 'none',
  finalUrl: '',
  errorCode: code,
  errorMessage: message,
});

/**
 * 探测直链元信息
 * HEAD 不可用时回退 Range GET，失败不抛错而是标注未知
 * @param rawUrl 原始地址
 * @param options 探测选项
 * @returns 探测结果
 */
export const probeUrl = async (
  rawUrl: string,
  options: ProbeUrlOptions = {},
): Promise<UrlProbeResult> => {
  const value = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return fallbackResult('unknown', '下载地址无法解析', 'INVALID_URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return fallbackResult(
      'unknown',
      '预检仅支持 HTTP/HTTPS',
      'UNSUPPORTED_SCHEME',
    );
  }
  if (parsed.username || parsed.password) {
    return fallbackResult(
      'blocked',
      '下载地址不允许携带凭据',
      'CREDENTIALS_DENIED',
    );
  }
  if (isPrivateHostname(parsed.hostname)) {
    return fallbackResult('blocked', '拒绝访问私网或回环地址', 'PRIVATE_URL');
  }

  const requestOptions = {
    fetcher: options.fetcher ?? fetch,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxRedirects: options.maxRedirects ?? DEFAULT_MAX_REDIRECTS,
    resolveHost: options.resolveHost,
  };

  let headFailure: UrlPreflightError | null = null;
  try {
    const head = await requestFollowingRedirects(
      value,
      'HEAD',
      {},
      requestOptions,
    );
    cancelBody(head.response);
    if (head.response.status < 400) {
      return buildProbeResult('head', head);
    }
    headFailure = new UrlPreflightError(
      `HTTP_${head.response.status}`,
      `HEAD 请求返回 ${head.response.status}`,
    );
  } catch (error) {
    headFailure = toPreflightError(error, 'HEAD_FAILED');
    if (headFailure.blocked) {
      return fallbackResult('blocked', headFailure.message, headFailure.code);
    }
  }

  try {
    const ranged = await requestFollowingRedirects(
      value,
      'GET',
      { range: 'bytes=0-0' },
      requestOptions,
    );
    cancelBody(ranged.response);
    if (ranged.response.status >= 400) {
      return fallbackResult(
        'unknown',
        `Range 请求返回 ${ranged.response.status}`,
        `HTTP_${ranged.response.status}`,
      );
    }
    return buildProbeResult('range', ranged);
  } catch (error) {
    const rangeFailure = toPreflightError(error, 'RANGE_FAILED');
    if (rangeFailure.blocked) {
      return fallbackResult('blocked', rangeFailure.message, rangeFailure.code);
    }
    const message = headFailure
      ? `${headFailure.message}；${rangeFailure.message}`
      : rangeFailure.message;
    return fallbackResult('unknown', message, rangeFailure.code);
  }
};
