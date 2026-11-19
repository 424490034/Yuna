import { MediaError } from './errors';
import type { MediaSegmentEngine, MediaSegmentRequest } from './types';

/** 默认 HTTP 分段引擎选项 */
export interface HttpSegmentEngineOptions {
  /** fetch 实现 */
  fetchImpl?: typeof fetch;
  /** 分段 URL 安全校验（每次重定向都会调用） */
  guardUrl?: (url: string) => Promise<void>;
  /** 最大重定向次数 */
  maxRedirects?: number;
}

/** 需要跟随的重定向状态码 */
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** 默认最大重定向次数 */
const DEFAULT_MAX_REDIRECTS = 5;

/**
 * 创建默认 HTTP 分段引擎
 * @param options 引擎选项
 * @returns 分段引擎
 */
export const createHttpSegmentEngine = (
  options: HttpSegmentEngineOptions = {},
): MediaSegmentEngine => {
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const guardUrl = options.guardUrl;

  /**
   * 跟随重定向并在每一跳执行 URL 安全校验
   * @param rawUrl 原始地址
   * @param headers 请求头
   * @param signal 取消信号
   * @returns 最终响应
   */
  const fetchWithRedirects = async (
    rawUrl: string,
    headers: Record<string, string>,
    signal: AbortSignal,
  ): Promise<Response> => {
    let current = new URL(rawUrl);
    for (let count = 0; count <= maxRedirects; count += 1) {
      if (guardUrl) {
        await guardUrl(current.toString());
      }
      const response = await fetchImpl(current, {
        headers,
        signal,
        cache: 'no-store',
        redirect: 'manual',
      });
      const location = response.headers.get('location');
      if (!REDIRECT_STATUSES.has(response.status) || !location) {
        return response;
      }
      if (count >= maxRedirects) {
        await response.body?.cancel();
        throw new MediaError(
          502,
          'MEDIA_SEGMENT_REDIRECT',
          '分片重定向次数超出限制',
          'media-network',
        );
      }
      current = new URL(location, current);
      await response.body?.cancel();
    }
    throw new MediaError(
      502,
      'MEDIA_SEGMENT_REDIRECT',
      '分片重定向次数超出限制',
      'media-network',
    );
  };

  return {
    async download(request: MediaSegmentRequest): Promise<Buffer> {
      const controller = new AbortController();
      /** 转发外部取消 */
      const onAbort = (): void => controller.abort();
      if (request.signal.aborted) {
        controller.abort();
      } else {
        request.signal.addEventListener('abort', onAbort, { once: true });
      }
      const timer = setTimeout(() => controller.abort(), request.timeoutMs);
      try {
        const headers = { ...request.headers };
        if (request.range) {
          const end = request.range.offset + request.range.length - 1;
          headers.range = `bytes=${request.range.offset}-${end}`;
        }
        const response = await fetchWithRedirects(
          request.url,
          headers,
          controller.signal,
        );
        if (!response.ok) {
          throw new MediaError(
            502,
            'MEDIA_SEGMENT_HTTP',
            `分片请求失败：${response.status}`,
            'media-network',
          );
        }
        const declared = Number(response.headers.get('content-length') ?? 0);
        if (Number.isFinite(declared) && declared > request.maxBytes) {
          throw new MediaError(
            400,
            'MEDIA_LIMIT',
            '分片大小超出限制',
            'media-limit',
          );
        }
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length > request.maxBytes) {
          throw new MediaError(
            400,
            'MEDIA_LIMIT',
            '分片大小超出限制',
            'media-limit',
          );
        }
        return buffer;
      } catch (error) {
        if (error instanceof MediaError) {
          throw error;
        }
        if (request.signal.aborted) {
          throw new Error('分片下载已取消');
        }
        throw new MediaError(
          502,
          'MEDIA_NETWORK',
          error instanceof Error ? error.message : '分片网络请求失败',
          'media-network',
        );
      } finally {
        clearTimeout(timer);
        request.signal.removeEventListener('abort', onAbort);
      }
    },
  };
};
