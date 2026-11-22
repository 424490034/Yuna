import { HttpError } from '../errors';
import type { TrackerProbeResult } from './types';
import { isHttpUrl, parseProbeUrl, toTransport } from './urlPolicy';

/** 默认超时毫秒 */
const DEFAULT_TIMEOUT_MS = 5000;
/** 默认最大重定向次数 */
const DEFAULT_MAX_REDIRECTS = 5;
/** 默认最大读取字节 */
const DEFAULT_MAX_BYTES = 64 * 1024;
/** 允许跟随的重定向状态码 */
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/** HTTP 探测选项 */
export interface HttpProbeOptions {
  /** 超时毫秒 */
  timeoutMs?: number;
  /** 最大重定向次数 */
  maxRedirects?: number;
  /** 最大读取字节 */
  maxBytes?: number;
}

/**
 * 读取有限响应体后立即取消
 * @param response 响应
 * @param maxBytes 上限字节
 */
const drainLimited = async (
  response: Response,
  maxBytes: number,
): Promise<void> => {
  if (!response.body) {
    return;
  }
  const reader = response.body.getReader();
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        return;
      }
      total += value?.byteLength ?? 0;
      if (total > maxBytes) {
        await reader.cancel();
        return;
      }
    }
  } catch {
    await reader.cancel().catch(() => undefined);
  }
};

/**
 * 探测 HTTP/HTTPS Tracker，手动跟随并校验重定向
 * @param rawUrl Tracker 地址
 * @param options 探测选项
 * @returns 探测结果
 */
export const probeHttpTracker = async (
  rawUrl: string,
  options: HttpProbeOptions = {},
): Promise<TrackerProbeResult> => {
  const parsed = parseProbeUrl(rawUrl);
  if (!isHttpUrl(parsed)) {
    throw new HttpError(
      400,
      'INVALID_TRACKER_URL',
      'HTTP 探测仅支持 http/https',
    );
  }
  const transport = toTransport(parsed);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  let current = parsed;
  let redirects = 0;

  try {
    for (;;) {
      const response = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { accept: '*/*', 'user-agent': 'yuna-tracker-probe' },
      });
      if (REDIRECT_STATUS.has(response.status) && response.headers.has('location')) {
        await drainLimited(response, maxBytes);
        redirects += 1;
        if (redirects > maxRedirects) {
          throw new Error('重定向次数超过上限');
        }
        const location = response.headers.get('location') ?? '';
        const next = parseProbeUrl(new URL(location, current).toString());
        if (!isHttpUrl(next)) {
          throw new Error('重定向到非 HTTP(S) 地址');
        }
        current = next;
        continue;
      }
      await drainLimited(response, maxBytes);
      const probedAt = Date.now();
      return {
        url: rawUrl,
        transport,
        reachable: response.status < 500,
        status: response.status,
        latencyMs: Math.max(0, probedAt - startedAt),
        error: response.status < 500 ? '' : `HTTP ${response.status}`,
        probedAt,
      };
    }
  } catch (error) {
    const probedAt = Date.now();
    const message = controller.signal.aborted
      ? '探测超时'
      : error instanceof Error
        ? error.message
        : '探测失败';
    return {
      url: rawUrl,
      transport,
      reachable: false,
      status: 0,
      latencyMs: Math.max(0, probedAt - startedAt),
      error: message,
      probedAt,
    };
  } finally {
    clearTimeout(timer);
  }
};
