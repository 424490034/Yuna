import { deadline } from '@deepseek-ai/dsh-timeout';

import type { MediaDownloadLimits } from './types';
import { isPrivateHostname } from '../downloadBridge/urlPolicy';
import {
  MediaProbeError,
  type MediaProbeFetcher,
  type MediaProbeText,
} from './probeTypes';

/** 默认地址安全校验（仅字面私网判断） */
const defaultGuardUrl = async (url: string): Promise<void> => {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new MediaProbeError('media-invalid-request', '媒体地址仅支持 HTTP/HTTPS');
  }
  if (isPrivateHostname(parsed.hostname)) {
    throw new MediaProbeError('media-invalid-request', '拒绝访问私网地址');
  }
};

/** 默认清单抓取器 */
export const defaultFetcher: MediaProbeFetcher = async (url, options) => {
  if (options.redirects < 0) {
    throw new MediaProbeError('media-network', '媒体清单重定向次数超出限制');
  }
  const requestDeadline = deadline(undefined, options.timeoutMs, 'MEDIA_PROBE_TIMEOUT');
  try {
    const response = await fetch(url, {
      headers: options.headers,
      redirect: 'manual',
      cache: 'no-store',
      signal: requestDeadline.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new MediaProbeError('media-network', '媒体清单重定向地址缺失');
      }
      const nextUrl = new URL(location, url).toString();
      await options.guardUrl(nextUrl);
      return defaultFetcher(nextUrl, {
        ...options,
        redirects: options.redirects - 1,
      });
    }
    if (!response.ok) {
      throw new MediaProbeError(
        'media-network',
        `媒体清单请求失败（${response.status}）`,
      );
    }
    const declaredLength = Number(response.headers.get('content-length') ?? 0);
    if (declaredLength > options.maxBytes) {
      throw new MediaProbeError('media-limit', '媒体清单超出大小限制');
    }
    const reader = response.body?.getReader();
    if (!reader) {
      throw new MediaProbeError('media-network', '媒体清单响应为空');
    }
    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) {
        break;
      }
      total += chunk.value.byteLength;
      if (total > options.maxBytes) {
        await reader.cancel();
        throw new MediaProbeError('media-limit', '媒体清单超出大小限制');
      }
      chunks.push(Buffer.from(chunk.value));
    }
    return {
      text: new TextDecoder('utf-8').decode(Buffer.concat(chunks)),
      finalUrl: url,
    };
  } catch (error) {
    if (error instanceof MediaProbeError) {
      throw error;
    }
    throw new MediaProbeError('media-network', '媒体清单请求失败');
  } finally {
    requestDeadline[Symbol.dispose]();
  }
};

/**
 * 抓取清单并校验重定向深度
 * @param url 清单地址
 * @param context 抓取上下文
 * @returns 清单文本
 */
export const fetchManifest = async (
  url: string,
  context: {
    headers: Record<string, string>;
    limits: Pick<
      MediaDownloadLimits,
      'manifestBytes' | 'maxSegments' | 'requestTimeoutMs' | 'redirects'
    >;
    guardUrl: (url: string) => Promise<void>;
    fetcher: MediaProbeFetcher;
  },
): Promise<MediaProbeText> => {
  await context.guardUrl(url);
  if (context.limits.redirects < 0) {
    throw new MediaProbeError('media-network', '媒体清单重定向次数超出限制');
  }
  return context.fetcher(url, {
    headers: context.headers,
    timeoutMs: context.limits.requestTimeoutMs,
    maxBytes: context.limits.manifestBytes,
    redirects: context.limits.redirects,
    guardUrl: context.guardUrl,
  });
};

/**
 * 读取默认安全校验
 * @returns 校验函数
 */
export const getDefaultProbeGuard = (): ((url: string) => Promise<void>) =>
  defaultGuardUrl;
