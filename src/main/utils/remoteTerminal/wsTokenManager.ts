import crypto from 'crypto';
import { getRemoteTerminalAccessConfig } from './accessConfig';

/** WS Token TTL: 6 小时 */
const WS_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;

/** WS Token 类型 */
export type WsToken = {
  token: string;
  bindId: string;
  createdAt: number;
  expiresAt: number;
  /** 创建时的配置版本（配置变更后旧 token 失效） */
  authVersion: number;
};

/** 校验结果类型 */
type WsTokenValidationResult =
  | { valid: true; session: WsToken }
  | { valid: false; code: 'TOKEN_REQUIRED' | 'TOKEN_INVALID' | 'TOKEN_EXPIRED' | 'TOKEN_STALE' };

/** 内存 Token 存储 */
const tokens = new Map<string, WsToken>();

/** 清除过期或版本过期的 Token */
const clearExpiredTokens = (): void => {
  const now = Date.now();
  const authVersion = getRemoteTerminalAccessConfig().authVersion;
  tokens.forEach((token, key) => {
    if (token.expiresAt <= now || token.authVersion !== authVersion) {
      tokens.delete(key);
    }
  });
};

/** 创建 WS Token（关联到 TOTP 绑定 ID 与当前配置版本） */
export const createWsToken = (bindId: string): { token: string; expiresAt: number } => {
  clearExpiredTokens();
  const authVersion = getRemoteTerminalAccessConfig().authVersion;
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + WS_TOKEN_TTL_MS;
  tokens.set(token, { token, bindId, createdAt: Date.now(), expiresAt, authVersion });
  return { token, expiresAt };
};

/** 验证 WS Token（时序安全比较 + 版本比对） */
export const validateWsToken = (token?: string): WsTokenValidationResult => {
  clearExpiredTokens();
  if (!token?.trim()) {
    return { valid: false, code: 'TOKEN_REQUIRED' };
  }
  let found: WsToken | undefined;
  for (const [storedToken, session] of tokens) {
    if (storedToken.length === token.length) {
      try {
        if (crypto.timingSafeEqual(Buffer.from(storedToken), Buffer.from(token))) {
          found = session;
          break;
        }
      } catch {
        continue;
      }
    }
  }
  if (!found) {
    return { valid: false, code: 'TOKEN_INVALID' };
  }
  // 配置变更（authVersion 自增）后旧 token 失效
  if (found.authVersion !== getRemoteTerminalAccessConfig().authVersion) {
    tokens.delete(found.token);
    return { valid: false, code: 'TOKEN_STALE' };
  }
  if (found.expiresAt <= Date.now()) {
    tokens.delete(found.token);
    return { valid: false, code: 'TOKEN_EXPIRED' };
  }
  return { valid: true, session: found };
};

/** 吊销 WS Token */
export const revokeWsToken = (token: string): void => {
  tokens.delete(token);
};