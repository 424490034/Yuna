import { randomBytes } from 'node:crypto';

/** 登录流程状态 */
export interface LoginState {
  /** 防伪状态 */
  state: string;
  /** ID Token 随机数 */
  nonce: string;
  /** PKCE 校验码 */
  codeVerifier: string;
  /** 回调地址 */
  redirectUri: string;
  /** 登录后返回路径 */
  returnTo: string;
  /** 创建时间 */
  createdAt: number;
  /** 过期时间 */
  expiresAt: number;
}

/** 登录状态存储 */
export interface LoginStateStore {
  /** 创建状态 */
  create(input: {
    redirectUri: string;
    returnTo?: string;
    ttlMs?: number;
  }): LoginState;
  /** 读取并消费状态 */
  consume(state: string): LoginState | null;
  /** 清理过期状态 */
  cleanup(now?: number): number;
}

/** 默认有效期 10 分钟 */
const DEFAULT_TTL_MS = 10 * 60 * 1000;

/** 最大保留状态数 */
const MAX_STATES = 1000;

/**
 * 校验返回路径，禁止开放重定向
 * @param raw 原始路径
 * @returns 安全相对路径
 */
export const sanitizeReturnTo = (raw: string | undefined): string => {
  const value = (raw || '').trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/';
  }
  return value.slice(0, 512);
};

/**
 * 创建登录状态存储
 * @param now 时间源
 * @returns 登录状态存储
 */
export const createLoginStateStore = (now: () => number = Date.now): LoginStateStore => {
  const states = new Map<string, LoginState>();

  /** 清理过期状态 */
  const cleanup = (timestamp = now()): number => {
    let removed = 0;
    for (const [key, value] of states) {
      if (value.expiresAt <= timestamp) {
        states.delete(key);
        removed += 1;
      }
    }
    return removed;
  };

  return {
    create(input: {
      redirectUri: string;
      returnTo?: string;
      ttlMs?: number;
    }): LoginState {
      const timestamp = now();
      cleanup(timestamp);
      while (states.size >= MAX_STATES) {
        const oldest = states.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        states.delete(oldest);
      }
      const state: LoginState = {
        state: randomBytes(24).toString('base64url'),
        nonce: randomBytes(24).toString('base64url'),
        codeVerifier: randomBytes(32).toString('base64url'),
        redirectUri: input.redirectUri,
        returnTo: sanitizeReturnTo(input.returnTo),
        createdAt: timestamp,
        expiresAt: timestamp + (input.ttlMs ?? DEFAULT_TTL_MS),
      };
      states.set(state.state, state);
      return state;
    },
    consume(state: string): LoginState | null {
      if (!state) {
        return null;
      }
      const record = states.get(state);
      if (!record) {
        return null;
      }
      states.delete(state);
      if (record.expiresAt <= now()) {
        return null;
      }
      return record;
    },
    cleanup,
  };
};
