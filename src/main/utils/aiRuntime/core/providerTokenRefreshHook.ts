/**
 * Provider access token 刷新钩子
 *
 * 口径：
 * - 核心网络层只声明刷新接口，不反向依赖 IDE/chat 层；
 * - IDE 层在模块加载时注册按 providerId 刷新并持久化的实现；
 * - 未注册时返回 null，调用方保持原有轮转逻辑。
 */

import { assertProviderEnabled } from './providerPolicyCore';

/** 刷新实现：成功返回新 accessToken，失败或无刷新凭据返回 null */
export type AccessTokenRefreshHandler = (
  providerId: string,
) => Promise<string | null>;

/** 已注册的刷新实现 */
const handlers = new Map<string, AccessTokenRefreshHandler>();

/**
 * 注册 provider 的 access token 刷新实现
 *
 * @param providerId provider 标识
 * @param handler 刷新实现
 */
export function registerAccessTokenRefreshHandler(
  providerId: string,
  handler: AccessTokenRefreshHandler,
): void {
  handlers.set(providerId, handler);
}

/** 判断 provider 是否具备刷新实现 */
export function hasAccessTokenRefreshHandler(providerId: string): boolean {
  return handlers.has(providerId) || handlers.has('*');
}

/**
 * 触发 provider access token 原地刷新
 *
 * @param providerId provider 标识
 * @returns 新 token；无实现或刷新失败返回 null
 */
export async function refreshAccessTokenForProvider(
  providerId: string,
): Promise<string | null> {
  // info 停用 provider 不触发刷新（请求链路同受统一断言保护）
  assertProviderEnabled(providerId);
  const handler = handlers.get(providerId) ?? handlers.get('*');
  if (!handler) {
    return null;
  }
  try {
    return await handler(providerId);
  } catch {
    return null;
  }
}

/** 清空注册表（测试用） */
export function clearAccessTokenRefreshHandlers(): void {
  handlers.clear();
}
