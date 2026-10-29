/**
 * 鉴权池 fetch：失败轮转（会话粘性 + 冷却）
 *
 * 口径：
 * - 同一端点配置多个凭据时，首选上次成功的 Key（会话粘性）；
 * - 401/403/429 视为凭据失败：进入冷却并轮转到下一个健康 Key；
 * - 请求体在轮转前一次性缓冲，保证多次尝试发送相同内容；
 * - 仅一个 Key 或请求体过大时原样透传，不增加开销。
 */

import { createAuthPool, type AuthPool } from './authPoolCore';
import {
  hasAccessTokenRefreshHandler,
  refreshAccessTokenForProvider,
} from './providerTokenRefreshHook';
// info 轮次钉注册表亲和解析（钉账户在 fetch 层选路的查询面）
import { resolveTurnPinnedAffinity } from './credentialPinCore';
import { aiLogger } from '../../logger';

/** 单个 provider 的鉴权池 */
const poolsByProvider = new Map<string, AuthPool>();

/** 最近成功的 Key（会话粘性） */
const lastGoodKeyByProvider = new Map<string, string>();

/** 每个 provider 已注册的 Key 签名（Key 集合变化时重建池） */
const keySignatureByProvider = new Map<string, string>();

/** 请求体缓冲上限（超过则不轮转，避免大请求重复占用内存） */
export const AUTH_ROTATION_MAX_BODY_BYTES = 8 * 1024 * 1024;

/** 判定状态码是否为凭据失败 */
export function isAuthFailureStatus(status: number): boolean {
  return status === 401 || status === 403 || status === 429;
}

/** 取或重建 provider 鉴权池 */
function poolFor(providerId: string, keys: readonly string[]): AuthPool {
  const signature = keys.join('\n');
  let pool = poolsByProvider.get(providerId);
  if (!pool || keySignatureByProvider.get(providerId) !== signature) {
    pool = createAuthPool();
    for (const key of keys) {
      pool.register({ id: key, providerId });
    }
    poolsByProvider.set(providerId, pool);
    keySignatureByProvider.set(providerId, signature);
    lastGoodKeyByProvider.delete(providerId);
  }
  return pool;
}

/** 从请求头或 URL 中提取当前使用的 Key */
export function extractRequestKey(
  url: string,
  headers: Headers,
  keys: readonly string[],
): string | undefined {
  const candidates = new Set(keys);
  for (const [, value] of headers.entries()) {
    for (const key of candidates) {
      if (value === key || value.includes(key)) {
        return key;
      }
    }
  }
  const urlKey = new URL(url).searchParams.get('key');
  if (urlKey && candidates.has(urlKey)) {
    return urlKey;
  }
  return undefined;
}

/** 把 Key 从请求头与 URL 中替换掉 */
export function rewriteRequestKey(
  url: string,
  headers: Headers,
  from: string,
  to: string,
): { url: string; headers: Headers } {
  const nextHeaders = new Headers(headers);
  for (const [name, value] of nextHeaders.entries()) {
    if (value === from) {
      nextHeaders.set(name, to);
      continue;
    }
    if (value.includes(from)) {
      nextHeaders.set(name, value.split(from).join(to));
    }
  }
  let nextUrl = url;
  try {
    const parsed = new URL(url);
    if (parsed.searchParams.get('key') === from) {
      parsed.searchParams.set('key', to);
      nextUrl = parsed.toString();
    }
  } catch {
    // info 非标准 URL：只改写请求头
  }
  return { url: nextUrl, headers: nextHeaders };
}

/** 请求快照（轮转期间复用同一 body） */
interface RotationRequest {
  /** 方法 */
  method: string;
  /** 当前 URL */
  url: string;
  /** 当前请求头 */
  headers: Headers;
  /** 已经渲染好的请求体 */
  body?: ArrayBuffer;
  /** 中止信号 */
  signal: AbortSignal | null;
}

/** 构造实际发送的 Request */
function buildRequest(request: RotationRequest): Request {
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    ...(request.body ? { body: request.body.slice(0) } : {}),
    ...(request.signal ? { signal: request.signal } : {}),
  });
}

/** 归一化输入与初始化参数 */
async function normalizeRequest(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<RotationRequest | null> {
  const source =
    typeof input === 'string' || input instanceof URL
      ? new Request(input, init)
      : input;
  const method = (init?.method ?? source.method ?? 'GET').toUpperCase();
  const bodyless = method === 'GET' || method === 'HEAD';
  let body: ArrayBuffer | undefined;
  if (!bodyless) {
    const length = Number(source.headers.get('content-length') ?? '0');
    if (length > AUTH_ROTATION_MAX_BODY_BYTES) {
      return null;
    }
    body = await source.clone().arrayBuffer();
    if (body.byteLength > AUTH_ROTATION_MAX_BODY_BYTES) {
      return null;
    }
  }
  return {
    method,
    url: source.url,
    headers: new Headers(source.headers),
    ...(body ? { body } : {}),
    signal: init?.signal ?? source.signal ?? null,
  };
}

/**
 * 包装 fetch：凭据失败时在同端点账户间轮转
 *
 * @param providerId provider 标识
 * @param keys 候选 Key（首个为当前配置 Key）
 * @param baseFetch 基础 fetch
 * @returns 带鉴权轮转的 fetch
 */
// info 账号切换回调选项（供调用方清理账号级会话状态）
export interface AuthRotationOptions {
  // info 实际切换到兄弟账号时触发（from/to 为 API Key）
  onAccountSwitch?: (fromKey: string, toKey: string) => void;
  // info 主 Key 回收开关（opt-in，默认关）：开启后轮转出去的流量在主 Key 排名胜出（恢复健康）时回切；
  // info 关闭时保持原有粘性语义（粘住上次成功 Key，主 Key 恢复也不回切）
  reclaimPrimaryKey?: boolean;
}

export function withAuthKeyRotation(
  providerId: string,
  keys: readonly string[],
  baseFetch: typeof fetch,
  options?: AuthRotationOptions,
): typeof fetch {
  const uniqueKeys = [...new Set(keys.map((key) => key.trim()).filter((key) => key.length > 0))];
  // info 单 Key 但存在 OAuth 刷新实现时仍需包装，用于 401 原地刷新后重试
  if (!providerId || (uniqueKeys.length <= 1 && !hasAccessTokenRefreshHandler(providerId))) {
    return baseFetch;
  }
  const pool = poolFor(providerId, uniqueKeys);

  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = await normalizeRequest(input, init);
    if (!request) {
      return baseFetch(input, init);
    }
    const sdkKey = extractRequestKey(request.url, request.headers, uniqueKeys);
    if (!sdkKey) {
      return baseFetch(input, init);
    }
    // info 粘性偏好：轮次钉注册健康命中优先（失效/冷却已在解析面解钉回退）；
    // info 未注册时与现状一致——默认粘上次成功 Key，回收开启时优先主 Key（请求自带 Key）
    const affinity =
      resolveTurnPinnedAffinity({ pool, providerId }) ??
      (options?.reclaimPrimaryKey ? sdkKey : (lastGoodKeyByProvider.get(providerId) ?? sdkKey));
    const preferred = pool.select({ affinityAccountId: affinity }).accountId ?? sdkKey;
    if (preferred !== sdkKey) {
      options?.onAccountSwitch?.(sdkKey, preferred);
      const rewritten = rewriteRequestKey(request.url, request.headers, sdkKey, preferred);
      request.url = rewritten.url;
      request.headers = rewritten.headers;
    }
    const tried = new Set<string>([preferred]);
    let current = preferred;
    let response = await baseFetch(buildRequest(request));
    // info 401 优先原地刷新同一凭据，刷新成功后再重试一次，失败才进入 Key 轮转
    if (response.status === 401) {
      const refreshed = await refreshAccessTokenForProvider(providerId);
      if (refreshed && refreshed !== current) {
        options?.onAccountSwitch?.(current, refreshed);
        await response.body?.cancel().catch(() => undefined);
        aiLogger.info(`[aiRuntime] 401 原地刷新凭据后重试: provider=${providerId}`);
        const rewritten = rewriteRequestKey(request.url, request.headers, current, refreshed);
        request.url = rewritten.url;
        request.headers = rewritten.headers;
        current = refreshed;
        tried.add(refreshed);
        response = await baseFetch(buildRequest(request));
      }
    }
    while (
      isAuthFailureStatus(response.status) &&
      tried.size < uniqueKeys.length
    ) {
      await response.body?.cancel().catch(() => undefined);
      pool.markFailure(current);
      // info 轮转选下一跳：钉住 Key 已随本轮起始请求失败冷却，粘性排除当前 Key 后由池排名接管
      const next = pool.select({ affinityAccountId: current }).accountId;
      if (!next || tried.has(next)) {
        break;
      }
      aiLogger.info(
        `[aiRuntime] 凭据轮转: provider=${providerId} status=${response.status}`,
      );
      options?.onAccountSwitch?.(current, next);
      const rewritten = rewriteRequestKey(request.url, request.headers, current, next);
      request.url = rewritten.url;
      request.headers = rewritten.headers;
      current = next;
      tried.add(next);
      response = await baseFetch(buildRequest(request));
    }
    if (!isAuthFailureStatus(response.status)) {
      pool.markSuccess(current);
      lastGoodKeyByProvider.set(providerId, current);
    }
    return response;
  }) as typeof fetch;
}

/** 清空轮转状态（测试与账号配置变更时调用） */
export function clearAuthRotationState(): void {
  poolsByProvider.clear();
  lastGoodKeyByProvider.clear();
  keySignatureByProvider.clear();
}
