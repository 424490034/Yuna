import type { Request } from 'express';
import { BridgeError } from './errors';
import { assertNoQueryToken, readBearerToken } from './httpHelpers';
import { isClientOriginValid } from './security';
import type { TrustedClientStore } from './tokenStore';
import type { StoredTrustedClient } from './types';

/** 请求认证器 */
export type BridgeAuthenticator = (req: Request) => StoredTrustedClient;

/**
 * 创建扩展请求认证器
 * 令牌来自 Authorization 头，来源必须与配对时一致
 * @param store 可信客户端存储
 * @returns 认证函数
 */
export const createBridgeAuthenticator = (
  store: TrustedClientStore,
): BridgeAuthenticator => {
  return (req: Request): StoredTrustedClient => {
    assertNoQueryToken(req);
    const token = readBearerToken(req);
    const client = store.findByToken(token);
    if (!client) {
      throw new BridgeError('invalid-token', '访问令牌无效或已撤销', 401);
    }
    if (
      !isClientOriginValid({
        origin: req.get('origin'),
        browser: client.browser,
        extensionId: client.extensionId,
        storedOrigin: client.origin,
      })
    ) {
      throw new BridgeError('origin-rejected', '扩展来源校验失败', 403);
    }
    return client;
  };
};
