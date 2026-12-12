// info 借用/外部托管 OAuth 登录的类型与常量
// info 外部源借来的登录仅存活于本进程：不落盘、不发远端、不由本进程刷新

import type { OmpOAuthCredential } from './credentialGate';

// info 借用行永不持有真实 refresh token，用占位符替代
export const LENT_REFRESH_SENTINEL = '__lent_external_token__';

// info 借用行 id 基址（落在 [2^52, 2^53)，高于一切存储行 id）
export const LENT_ID_BASE = 2 ** 52;

// info 借用行 id 掩码（保留低 52 位）
export const LENT_ID_MASK = (1n << 52n) - 1n;

// info 借出登录的外部源返回的 OAuth 凭据：剔除 refresh token 与一切可再铸令牌的私钥
export type SourcedOAuthCredential = Omit<OmpOAuthCredential, 'refreshToken'> & {
  // info 账户身份键（提供时与已存储账户去重；缺省不去重）
  identity?: string;
};

// info 一个借来的登录
export interface SourcedCredential {
  // info 源内稳定名称（行 id 由其派生，跨进程稳定）
  key: string;
  // info 凭据
  credential: SourcedOAuthCredential;
}

// info 借出登录的外部源（外部系统负责保活与刷新，本进程从不刷新）
export interface CredentialSource {
  // info 当前借出的全部登录（注册时、每个 pollMs、revalidate 时调用）
  list(signal?: AbortSignal): Promise<SourcedCredential[]>;
  // info 取 key 的当前令牌；返回 null 表示不再借出；与持有令牌相同视为未续期
  fetch(key: string, signal?: AbortSignal): Promise<SourcedOAuthCredential | null>;
  // info 重新列举间隔毫秒（缺省 60000）
  pollMs?: number;
}

// info 借用行持有的凭据（refresh token 恒为占位符，可携带身份键）
export type LentOAuthCredential = OmpOAuthCredential & { identity?: string };

// info 一条借来的登录行
export interface LentCredentialRow {
  // info 行 id（落在借用区间）
  readonly id: number;
  // info 所属 provider
  readonly provider: string;
  // info 源内 key
  readonly key: string;
  // info 当前凭据（refresh token 恒为占位符）
  credential: LentOAuthCredential;
  // info 被 disable 退役的旧 access；行保持隐藏直到源借出新令牌
  retired: string | undefined;
}

// info 借用登录的内存限流 block（永不写盘、绝不 disable）
export interface LentCredentialBlock {
  // info provider 级键（如 baseUrl）
  providerKey: string;
  // info block 作用域
  blockScope: string;
  // info block 截止时间
  blockedUntilMs: number;
  // info 实时用量可提前解除的最早时间
  reconcileAfterMs: number;
}

// info 借用登录 block 的对外形状（与存储行 block 结构相同）
export interface StoredLentBlock {
  // info 行 id
  credentialId: number;
  // info provider 级键
  providerKey: string;
  // info block 作用域
  blockScope: string;
  // info block 截止时间
  blockedUntilMs: number;
}

// info 借用登录的同步只读视图（供门控/列表按需读取）
export interface OmpLentCredentialView {
  // info 取 provider 当前可用（未退役、未过期）的借用 OAuth 凭据
  resolve(provider: string, now?: number): OmpOAuthCredential | undefined;
}

// info 借用登录的临时失败：仅短暂跳过，绝不 disable（definitive 恒为 false）
export class LentCredentialUnavailableError extends Error {
  // info 涉及 provider
  readonly provider: string;
  // info 是否确定性失败（借用登录恒为 false）
  readonly definitive = false;

  constructor(provider: string, reason: string, options?: { cause?: unknown }) {
    super(`Lent ${provider} login unavailable: ${reason}`, options);
    this.name = 'LentCredentialUnavailableError';
    this.provider = provider;
  }
}
