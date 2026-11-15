import { SUBMIT_IDEMPOTENCY_TTL_MS } from './constants';
import type { DownloadSubmitter } from './downloadSubmit';
import { readString } from './httpHelpers';
import { normalizeMediaInfo } from './mediaPolicy';
import { createMediaRateLimiter } from './mediaRateLimit';
import { redactUrlForLog } from './security';
import type { TrustedClientStore } from './tokenStore';
import type {
  DownloadSubmitResult,
  StoredTrustedClient,
} from './types';

/** 幂等缓存项 */
interface SubmitCacheEntry {
  /** 提交结果 */
  result: DownloadSubmitResult;
  /** 过期时间 */
  expiresAt: number;
}

/** 提交服务配置 */
export interface BridgeSubmissionServiceOptions {
  /** 下载提交器 */
  submitter: DownloadSubmitter;
  /** 可信客户端存储 */
  store: TrustedClientStore;
  /** 时钟 */
  now?: () => number;
}

/** 提交服务 */
export interface BridgeSubmissionService {
  /**
   * 提交下载任务
   * @param client 已认证客户端
   * @param payload 原始请求体
   * @returns 任务结果
   */
  submit(
    client: StoredTrustedClient,
    payload: Record<string, unknown>,
  ): Promise<DownloadSubmitResult>;
}

/**
 * 创建下载提交服务
 * @param options 配置
 * @returns 提交服务
 */
export const createBridgeSubmissionService = (
  options: BridgeSubmissionServiceOptions,
): BridgeSubmissionService => {
  const { submitter, store } = options;
  const now = options.now ?? Date.now;
  const cache = new Map<string, SubmitCacheEntry>();
  const mediaLimiter = createMediaRateLimiter({ now });

  /**
   * 清理过期幂等缓存
   */
  const prune = (): void => {
    const timestamp = now();
    cache.forEach((entry, key) => {
      if (entry.expiresAt <= timestamp) {
        cache.delete(key);
      }
    });
  };

  return {
    async submit(
      client: StoredTrustedClient,
      payload: Record<string, unknown>,
    ): Promise<DownloadSubmitResult> {
      const submitId =
        typeof payload.submitId === 'string' ? payload.submitId.slice(0, 128) : '';
      const cacheKey = submitId ? `${client.id}:${submitId}` : '';
      if (cacheKey) {
        prune();
        const cached = cache.get(cacheKey);
        if (cached) {
          return { ...cached.result, duplicate: true };
        }
      }
      const url = typeof payload.url === 'string' ? payload.url : '';
      const media = normalizeMediaInfo(payload.media);
      const headers =
        payload.headers &&
        typeof payload.headers === 'object' &&
        !Array.isArray(payload.headers)
          ? (payload.headers as Record<string, string>)
          : undefined;
      console.info('[DownloadBridge] 提交下载', {
        clientId: client.id,
        browser: client.browser,
        scheme: redactUrlForLog(url),
        hasCookies: Array.isArray(payload.cookies),
        mediaKind: media?.kind,
      });
      const releaseMedia = media ? mediaLimiter.begin(client.id) : null;
      try {
        const result = await submitter.submit({
          url,
          filename: readString(payload, 'filename'),
          referrer: readString(payload, 'referrer'),
          userAgent: readString(payload, 'userAgent'),
          cookies: Array.isArray(payload.cookies)
            ? (payload.cookies as Array<{ name: string; value: string }>)
            : undefined,
          headers,
          media,
          submitId: submitId || undefined,
        });
        if (cacheKey) {
          cache.set(cacheKey, {
            result,
            expiresAt: now() + SUBMIT_IDEMPOTENCY_TTL_MS,
          });
        }
        void store.touch(client.id).catch(() => undefined);
        return result;
      } finally {
        releaseMedia?.();
      }
    },
  };
};
