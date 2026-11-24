import { SUBMIT_IDEMPOTENCY_TTL_MS } from './constants';
import type { DownloadSubmitter } from './downloadSubmit';
import { readString } from './httpHelpers';
import { normalizeMediaInfo } from './mediaPolicy';
import { createMediaRateLimiter } from './mediaRateLimit';
import { redactUrlForLog } from './security';
import type { SubmitReceiptStore } from './submitReceiptStore';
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
  /** 持久幂等回执存储 */
  receipts?: SubmitReceiptStore;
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
  const { submitter, store, receipts } = options;
  const now = options.now ?? Date.now;
  const cache = new Map<string, SubmitCacheEntry>();
  // 同一幂等键的并发提交合并为一次执行，避免瞬发重复触发
  const inflight = new Map<string, Promise<DownloadSubmitResult>>();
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

  /**
   * 读取持久回执，任务已被移除时视为未命中
   * @param clientId 客户端标识
   * @param submitId 提交标识
   * @returns 任务标识；未命中返回 null
   */
  const readReceipt = (clientId: string, submitId: string): string | null => {
    if (!receipts) {
      return null;
    }
    const taskId = receipts.get(clientId, submitId);
    if (!taskId) {
      return null;
    }
    return receipts.isActive(taskId) ? taskId : null;
  };

  /**
   * 执行一次下载提交
   * @param client 已认证客户端
   * @param payload 原始请求体
   * @param submitId 提交标识
   * @returns 任务结果
   */
  const execute = async (
    client: StoredTrustedClient,
    payload: Record<string, unknown>,
    submitId: string,
  ): Promise<DownloadSubmitResult> => {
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
      if (submitId) {
        receipts?.put({
          clientId: client.id,
          submitId,
          taskId: result.taskId,
          createdAt: now(),
        });
      }
      void store.touch(client.id).catch(() => undefined);
      return result;
    } finally {
      releaseMedia?.();
    }
  };

  return {
    submit(
      client: StoredTrustedClient,
      payload: Record<string, unknown>,
    ): Promise<DownloadSubmitResult> {
      const submitId =
        typeof payload.submitId === 'string' ? payload.submitId.slice(0, 128) : '';
      const cacheKey = submitId ? `${client.id}:${submitId}` : '';
      if (!cacheKey) {
        return execute(client, payload, '');
      }
      prune();
      const cached = cache.get(cacheKey);
      if (cached) {
        // 任务被用户移除后不再复用缓存结果，允许重新下载
        if (!receipts || receipts.isActive(cached.result.taskId)) {
          return Promise.resolve({ ...cached.result, duplicate: true });
        }
        cache.delete(cacheKey);
      }
      const receiptTaskId = readReceipt(client.id, submitId);
      if (receiptTaskId) {
        return Promise.resolve({ taskId: receiptTaskId, duplicate: true });
      }
      const pending = inflight.get(cacheKey);
      if (pending) {
        // 后到的并发请求共享结果，但语义上属于重复提交
        return pending.then((result) => ({ ...result, duplicate: true }));
      }
      const task = execute(client, payload, submitId)
        .then((result) => {
          cache.set(cacheKey, {
            result,
            expiresAt: now() + SUBMIT_IDEMPOTENCY_TTL_MS,
          });
          return result;
        })
        .finally(() => {
          inflight.delete(cacheKey);
        });
      inflight.set(cacheKey, task);
      return task;
    },
  };
};
