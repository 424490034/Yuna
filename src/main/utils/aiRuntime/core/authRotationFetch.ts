/**
 * 鉴权池 fetch：失败轮转（会话粘性 + 冷却）
 *
 * 口径：
 * - 同一端点配置多个凭据时，首选上次成功的 Key（会话粘性）；
 * - 401/403/429 视为凭据失败：进入冷却并轮转到下一个健康 Key；
 * - Anthropic 模型级 404 表示账户缺该模型：轮转但不记账户冷却；
 * - 请求体在轮转前一次性缓冲，保证多次尝试发送相同内容；
 * - 仅一个 Key 或请求体过大时原样透传，不增加开销。
 */

import { createAuthPool, type AuthPool } from './authPoolCore';
import { isAnthropicModelNotFoundForRequest } from './anthropicModelNotFoundCore';
import {
  buildRequest,
  extractRequestKey,
  normalizeRequest,
  rewriteRequestKey,
} from './authRequestRewriteCore';
import {
  hasAccessTokenRefreshHandler,
  refreshAccessTokenForProvider,
} from './providerTokenRefreshHook';
// info 轮次钉注册表亲和解析（钉账户在 fetch 层选路的查询面）
import { resolveTurnPinnedAffinity } from './credentialPinCore';
import { getZeroRateLimitHeader } from './fetchRetryQuotaCore';
import { aiLogger } from '../../logger';

// info 请求改写与缓冲实现在独立核心模块，保留原导出面向既有调用方
export {
  AUTH_ROTATION_MAX_BODY_BYTES,
  extractRequestKey,
  rewriteRequestKey,
} from './authRequestRewriteCore';

/** 单个 provider 的鉴权池 */
const poolsByProvider = new Map<string, AuthPool>();

/** 最近成功的 Key（会话粘性） */
const lastGoodKeyByProvider = new Map<string, string>();

/** 每个 provider 已注册的 Key 签名（Key 集合变化时重建池） */
const keySignatureByProvider = new Map<string, string>();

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

// info 账号切换回调选项（供调用方清理账号级会话状态）
export interface AuthRotationOptions {
  // info 实际切换到兄弟账号时触发（from/to 为 API Key）
  onAccountSwitch?: (fromKey: string, toKey: string) => void;
  // info 主 Key 回收开关（opt-in，默认关）：开启后轮转出去的流量在主 Key 排名胜出（恢复健康）时回切；
  // info 关闭时保持原有粘性语义（粘住上次成功 Key，主 Key 恢复也不回切）
  reclaimPrimaryKey?: boolean;
  // info 真实当前账户 Key：切换判定与粘性回退都以它为准（缺省回退请求内 Key，兼容既有调用方）
  currentAccountKey?: () => string | undefined;
  // info 请求的主账户 Key：主 Key 回收与无可用账户时的回退目标（缺省取候选首位，兼容既有调用方）
  primaryKey?: string;
  // info 轮换时同步重绑请求体身份（如元数据 user_id），保证身份属于实际服务账户
  rewriteBodyOnAccountSwitch?: (body: string, fromKey: string, toKey: string) => string;
}

/** 轮换后按需重绑请求体身份（缺省不处理或非文本体原样保留） */
function applyBodyIdentityRewrite(
  request: { body?: ArrayBuffer },
  fromKey: string,
  toKey: string,
  rewrite?: (body: string, fromKey: string, toKey: string) => string,
): void {
  if (!rewrite || !request.body) {
    return;
  }
  try {
    const text = new TextDecoder().decode(request.body);
    const next = rewrite(text, fromKey, toKey);
    if (next !== text) {
      const encoded = new TextEncoder().encode(next);
      request.body = encoded.buffer.slice(
        encoded.byteOffset,
        encoded.byteOffset + encoded.byteLength,
      ) as ArrayBuffer;
    }
  } catch {
    // info 非文本体或解析失败时保持原体，避免阻断轮换
  }
}

/**
 * 包装 fetch：凭据失败时在同端点账户间轮转
 *
 * @param providerId provider 标识
 * @param keys 候选 Key（首个为当前配置 Key）
 * @param baseFetch 基础 fetch
 * @returns 带鉴权轮转的 fetch
 */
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
    // info 真实当前账户：调用方提供时以它为准，避免用请求内主 Key 猜测切换来源
    const currentAccount = options?.currentAccountKey?.()?.trim() || sdkKey;
    // info 粘性偏好：轮次钉注册健康命中优先（失效/冷却已在解析面解钉回退）；
    // info 未注册时与现状一致——默认粘上次成功 Key，回收开启时优先主 Key（请求自带 Key）
    const affinity =
      resolveTurnPinnedAffinity({ pool, providerId }) ??
      (options?.reclaimPrimaryKey ? sdkKey : (lastGoodKeyByProvider.get(providerId) ?? currentAccount));
    const preferred = pool.select({ affinityAccountId: affinity }).accountId ?? sdkKey;
    // info 以真实 current→selected 触发账号切换回调（同账号不发）
    if (preferred !== currentAccount) {
      options?.onAccountSwitch?.(currentAccount, preferred);
    }
    // info 请求内 Key 与选中账号不一致时改写鉴权头/查询参数
    if (preferred !== sdkKey) {
      const rewritten = rewriteRequestKey(request.url, request.headers, sdkKey, preferred);
      request.url = rewritten.url;
      request.headers = rewritten.headers;
      applyBodyIdentityRewrite(request, sdkKey, preferred, options?.rewriteBodyOnAccountSwitch);
    }
    // info 模型级 404 判定复用本次请求体，避免重复解析
    const detectModelNotFound = (target: Response): Promise<boolean> =>
      isAnthropicModelNotFoundForRequest({
        status: target.status,
        providerId,
        body: request.body,
        readText: () => target.clone().text().catch(() => ''),
      });
    const tried = new Set<string>([preferred]);
    let current = preferred;
    let response = await baseFetch(buildRequest(request));
    let modelNotFound = await detectModelNotFound(response);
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
        applyBodyIdentityRewrite(request, current, refreshed, options?.rewriteBodyOnAccountSwitch);
        current = refreshed;
        tried.add(refreshed);
        response = await baseFetch(buildRequest(request));
        modelNotFound = await detectModelNotFound(response);
      }
    }
    while (
      (isAuthFailureStatus(response.status) || modelNotFound) &&
      tried.size < uniqueKeys.length
    ) {
      await response.body?.cancel().catch(() => undefined);
      // info 模型级 404 只代表该账户缺这个模型，账户本身健康：不记账户冷却，只按本轮已尝试集合排除
      if (!modelNotFound) {
        pool.markFailure(current);
      }
      const next = modelNotFound
        ? pool.select({ excludeAccountIds: [...tried] }).accountId
        : // info 轮转选下一跳：钉住 Key 已随本轮起始请求失败冷却，粘性排除当前 Key 后由池排名接管
          pool.select({ affinityAccountId: current }).accountId;
      if (!next || tried.has(next)) {
        break;
      }
      aiLogger.info(
        `[aiRuntime] 凭据轮转: provider=${providerId} status=${response.status} reason=${
          modelNotFound
            ? 'model-not-found'
            : response.status === 429 && getZeroRateLimitHeader(response.headers) !== undefined
              ? 'zero-allowance'
              : 'auth'
        }`,
      );
      options?.onAccountSwitch?.(current, next);
      const rewritten = rewriteRequestKey(request.url, request.headers, current, next);
      request.url = rewritten.url;
      request.headers = rewritten.headers;
      applyBodyIdentityRewrite(request, current, next, options?.rewriteBodyOnAccountSwitch);
      current = next;
      tried.add(next);
      response = await baseFetch(buildRequest(request));
      modelNotFound = await detectModelNotFound(response);
    }
    if (!isAuthFailureStatus(response.status) && !modelNotFound) {
      pool.markSuccess(current);
      lastGoodKeyByProvider.set(providerId, current);
    }
    return response;
  }) as typeof fetch;
}

/**
 * 非 fetch 传输（WebSocket 等）的鉴权选择器：
 * 与 fetch 轮转共用同一账户池与会话粘性状态，负责选择 Key 与健康记账。
 */
export interface AuthRotationSelector {
  /** 候选 Key（去重后，首个为主 Key） */
  readonly keys: readonly string[];
  /** 选择本轮 Key（可能切换到兄弟账户，切换时触发 onAccountSwitch） */
  select(): { key: string; switchedFrom?: string };
  /** 记录该 Key 成功（更新粘性） */
  markSuccess(key: string): void;
  /** 记录该 Key 凭据失败（进入冷却，驱动后续轮转） */
  markFailure(key: string): void;
}

/**
 * 创建鉴权选择器（无 provider 或 Key 为空时返回 undefined）。
 *
 * @param providerId provider 标识
 * @param keys 候选 Key（首个为当前配置 Key）
 * @param options 轮转选项（账号切换回调 / 主 Key 回收）
 * @returns 选择器
 */
export function createAuthRotationSelector(
  providerId: string,
  keys: readonly string[],
  options?: AuthRotationOptions,
): AuthRotationSelector | undefined {
  const uniqueKeys = [...new Set(keys.map((key) => key.trim()).filter((key) => key.length > 0))];
  if (!providerId || uniqueKeys.length === 0) {
    return undefined;
  }
  const pool = poolFor(providerId, uniqueKeys);
  // info 主 Key 以调用方声明为准，缺省回退候选首位（兼容既有调用方）
  const primaryKey = options?.primaryKey?.trim() || uniqueKeys[0];
  return {
    keys: uniqueKeys,
    select() {
      // info 真实当前账户：切换判定与粘性回退都以它为准，避免用主 Key 猜测来源
      const current = options?.currentAccountKey?.()?.trim() || primaryKey;
      // info 粘性偏好与非 fetch 传输保持一致：轮次钉 > 主 Key 回收 > 上次成功 Key
      const affinity =
        resolveTurnPinnedAffinity({ pool, providerId }) ??
        (options?.reclaimPrimaryKey ? primaryKey : (lastGoodKeyByProvider.get(providerId) ?? current));
      const selected = pool.select({ affinityAccountId: affinity }).accountId ?? primaryKey;
      // info 以真实 current→selected 触发账号切换回调（同账号不发）
      if (selected !== current) {
        options?.onAccountSwitch?.(current, selected);
        return { key: selected, switchedFrom: current };
      }
      return { key: selected };
    },
    markSuccess(key: string) {
      pool.markSuccess(key);
      lastGoodKeyByProvider.set(providerId, key);
    },
    markFailure(key: string) {
      pool.markFailure(key);
    },
  };
}

/** 清空轮转状态（测试与账号配置变更时调用） */
export function clearAuthRotationState(): void {
  poolsByProvider.clear();
  lastGoodKeyByProvider.clear();
  keySignatureByProvider.clear();
}
