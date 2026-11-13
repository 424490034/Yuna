import axios, { type AxiosProxyConfig } from 'axios';
import { PROXY_SCOPES } from '../shared/constants';
import { isBypassedHost } from '../proxy/bypass';
import { convertToAxiosProxy } from '../utils/tracker';
import { normalizeTrackerUrl } from './selector';
import {
  TRACKER_MAX_SOURCE_BYTES,
  TRACKER_MAX_SOURCE_URLS,
  TRACKER_SOURCE_TIMEOUT_MS,
} from './constants';
import type {
  TrackerProxyConfig,
  TrackerSource,
  TrackerSourceFailure,
  TrackerSourceFetchStatus,
  TrackerSourceSnapshot,
} from './types';

/** 来源抓取错误 */
export class SourceError extends Error {
  constructor(
    readonly code: TrackerSourceFailure,
    readonly retryAfterMs?: number,
  ) {
    super(code);
  }
}

/**
 * 解析来源文本为 Tracker 列表
 * @param text 来源文本
 * @returns 规范化且去重后的 Tracker
 */
export const parseTrackerSource = (text: string): string[] => {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
  if (lines.some((line) => /[<>]/.test(line))) {
    throw new SourceError('invalid');
  }
  const urls = [
    ...new Set(
      lines
        .map((line) => normalizeTrackerUrl(line))
        .filter((url): url is string => url !== null),
    ),
  ];
  if (lines.length > 0 && urls.length === 0) {
    throw new SourceError('invalid');
  }
  if (urls.length > TRACKER_MAX_SOURCE_URLS) {
    throw new SourceError('limit');
  }
  return urls;
};

/**
 * 解析响应大小并做上限校验
 * @param data 响应体
 * @param contentLength 响应头 Content-Length
 * @returns 文本
 */
const readLimited = (data: unknown, contentLength?: string): string => {
  if (Number(contentLength ?? 0) > TRACKER_MAX_SOURCE_BYTES) {
    throw new SourceError('limit');
  }
  const text = typeof data === 'string' ? data : '';
  if (Buffer.byteLength(text) > TRACKER_MAX_SOURCE_BYTES) {
    throw new SourceError('limit');
  }
  return text;
};

/**
 * 解析 Retry-After 响应头
 * @param value 响应头值
 * @returns 等待毫秒数
 */
const parseRetryAfter = (value: string | undefined): number | undefined => {
  if (!value) {
    return undefined;
  }
  const delay = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(delay)
    ? Math.max(0, Math.min(delay, 12 * 3_600_000))
    : undefined;
};

/**
 * 构造 Axios 代理配置
 * @param proxy 代理配置
 * @param target 目标地址
 * @returns Axios 代理配置
 */
const resolveAxiosProxy = (
  proxy: TrackerProxyConfig,
  target: string,
): AxiosProxyConfig | undefined => {
  if (
    !proxy.enable ||
    !proxy.server ||
    !proxy.scope.includes(PROXY_SCOPES.UPDATE_TRACKERS)
  ) {
    return undefined;
  }
  try {
    const hostname = new URL(target).hostname;
    if (proxy.bypass && isBypassedHost(hostname, proxy.bypass)) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  return convertToAxiosProxy(proxy.server) as AxiosProxyConfig | undefined;
};

/**
 * 抓取单个来源
 * @param source 来源
 * @param proxy 代理配置
 * @param cache 已有快照
 * @param signal 取消信号
 * @returns 抓取结果
 */
export const fetchSource = async (
  source: TrackerSource,
  proxy: TrackerProxyConfig,
  cache: Record<string, TrackerSourceSnapshot> = {},
  signal?: AbortSignal,
): Promise<TrackerSourceFetchStatus> => {
  const startedAt = Date.now();
  const previous = cache?.[source.id];
  const headers: Record<string, string> = {
    Accept: 'text/plain, */*',
    'Cache-Control': 'no-cache',
    Pragma: 'no-cache',
  };
  if (previous?.etag) {
    headers['If-None-Match'] = previous.etag;
  }
  if (previous?.lastModified) {
    headers['If-Modified-Since'] = previous.lastModified;
  }

  try {
    const response = await axios.get(source.url, {
      timeout: TRACKER_SOURCE_TIMEOUT_MS,
      proxy: resolveAxiosProxy(proxy, source.url),
      responseType: 'text',
      transformResponse: [(data) => data],
      maxContentLength: TRACKER_MAX_SOURCE_BYTES,
      maxBodyLength: TRACKER_MAX_SOURCE_BYTES,
      validateStatus: () => true,
      headers,
      signal,
    });
    const status = response.status ?? 200;
    if (status === 304) {
      if (!previous || previous.lastSuccessAt === null) {
        throw new SourceError('missing-cache');
      }
      return {
        ok: true,
        count: previous.urls.length,
        elapsedMs: Date.now() - startedAt,
        urls: previous.urls,
        notModified: true,
        etag: previous.etag,
        lastModified: previous.lastModified,
      };
    }
    if (status < 200 || status >= 300) {
      throw new SourceError(
        'http',
        parseRetryAfter(response.headers?.['retry-after'] as string | undefined),
      );
    }
    const text = readLimited(
      response.data,
      response.headers?.['content-length'] as string | undefined,
    );
    const urls = parseTrackerSource(text);
    return {
      ok: true,
      count: urls.length,
      elapsedMs: Date.now() - startedAt,
      urls,
      notModified: false,
      etag: (response.headers?.['etag'] as string | undefined) ?? previous?.etag,
      lastModified:
        (response.headers?.['last-modified'] as string | undefined) ??
        previous?.lastModified,
    };
  } catch (error) {
    const failure: TrackerSourceFailure =
      error instanceof SourceError
        ? error.code
        : /maxContentLength|maxBodyLength/i.test(
              (error as { message?: string }).message ?? '',
            )
          ? 'limit'
          : 'network';
    return {
      ok: false,
      count: 0,
      elapsedMs: Date.now() - startedAt,
      failure,
      error: failure,
      retryAfterMs:
        error instanceof SourceError ? error.retryAfterMs : undefined,
    };
  }
};
