import crypto from 'crypto';

/** WS Token TTL: 6 小时 */
const WS_TOKEN_TTL_MS = 6 * 60 * 60 * 1000;

/** WS Token 类型 */
export type WsToken = {
  token: string;
  bindId: string;
  createdAt: number;
  expiresAt: number;
};

/** 校验结果类型 */
type WsTokenValidationResult =
  | { valid: true; session: WsToken }
  | { valid: false; code: 'TOKEN_REQUIRED' | 'TOKEN_INVALID' | 'TOKEN_EXPIRED' };

/** 内存 Token 存储 */
const tokens = new Map<string, WsToken>();

/** 清除过期 Token */
const clearExpiredTokens = (): void => {
  const now = Date.now();
  tokens.forEach((token, key) => {
    if (token.expiresAt <= now) {
      tokens.delete(key);
    }
  });
};

/** 创建 WS Token（关联到 TOTP 绑定 ID） */
export const createWsToken = (bindId: string): { token: string; expiresAt: number } => {
  clearExpiredTokens();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + WS_TOKEN_TTL_MS;
  tokens.set(token, { token, bindId, createdAt: Date.now(), expiresAt });
  return { token, expiresAt };
};

/** 验证 WS Token（时序安全比较） */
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
