import type { OidcHttpRequest } from './tokenExchange';

/**
 * 解析用户信息响应
 * @param raw 原始响应
 * @returns 声明集合
 */
const parseUserInfo = (raw: unknown): Record<string, unknown> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw as Record<string, unknown>;
};

/**
 * 创建用户信息读取函数
 * @param request 带超时请求函数
 * @returns 读取函数
 */
export const createUserInfoFetcher = (
  request: OidcHttpRequest,
): ((
  accessToken: string,
  endpoint: string,
) => Promise<Record<string, unknown>>) => {
  return async (accessToken, endpoint) => {
    if (!accessToken || !endpoint) {
      return {};
    }
    try {
      const response = await request(endpoint, {
        method: 'GET',
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: 'application/json',
        },
      });
      if (!response.ok) {
        return {};
      }
      return parseUserInfo(await response.json());
    } catch {
      return {};
    }
  };
};
