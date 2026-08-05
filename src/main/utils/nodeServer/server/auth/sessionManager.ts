import crypto from 'crypto';

/** Session TTL: 6 小时 */
const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

/** Session 类型 */
export type TotpSession = {
  token: string;
  bindId: string;
  createdAt: number;
  expiresAt: number;
};

/** 验证结果类型 */
type SessionValidationResult =
  | { valid: true; session: TotpSession }
  | { valid: false; code: 'TOKEN_REQUIRED' | 'TOKEN_INVALID' | 'TOKEN_EXPIRED' };

/** 内存 Session 存储 */
const sessions = new Map<string, TotpSession>();

/** 清除过期 Session */
const clearExpiredSessions = (): void => {
  const now = Date.now();
  sessions.forEach((session, token) => {
    if (session.expiresAt <= now) {
      sessions.delete(token);
    }
  });
};

/** 创建 Session Token（关联到绑定 ID） */
export const createSession = (bindId: string): { token: string; expiresAt: number } => {
  clearExpiredSessions();

  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const session: TotpSession = { token, bindId, createdAt: Date.now(), expiresAt };

  sessions.set(token, session);
  return { token, expiresAt };
};

/** 验证 Session Token（时序安全比较） */
export const validateSession = (token?: string): SessionValidationResult => {
  clearExpiredSessions();

  if (!token?.trim()) {
    return { valid: false, code: 'TOKEN_REQUIRED' };
  }

  // 使用 timingSafeEqual 防止时序攻击
  let foundSession: TotpSession | undefined;
  for (const [storedToken, session] of sessions) {
    if (storedToken.length === token.length) {
      try {
        if (crypto.timingSafeEqual(Buffer.from(storedToken), Buffer.from(token))) {
          foundSession = session;
          break;
        }
      } catch {
        continue;
      }
    }
  }

  if (!foundSession) {
    return { valid: false, code: 'TOKEN_INVALID' };
  }

  if (foundSession.expiresAt <= Date.now()) {
    sessions.delete(foundSession.token);
    return { valid: false, code: 'TOKEN_EXPIRED' };
  }

  return { valid: true, session: foundSession };
};

/** 吊销 Session Token */
export const revokeSession = (token: string): void => {
  sessions.delete(token);
};