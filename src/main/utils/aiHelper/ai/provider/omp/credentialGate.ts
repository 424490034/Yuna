// info OMP Provider 凭据门控（纯函数）：只声明 ready/skipped，绝不在无凭据时伪造成功

import { findOmpProviderEnvApiKey, type OmpEnv } from './registry';
import type { OmpProviderAuthMode, OmpProviderDefinition } from './types';
import type { OmpLentCredentialView } from './credentialSourceTypes';

// info OAuth 凭据快照（access/refresh/过期时间）
export interface OmpOAuthCredential {
  // info 访问令牌
  accessToken?: string;
  // info 刷新令牌
  refreshToken?: string;
  // info 过期时间 epoch ms（缺省视为未知）
  expiresAt?: number;
}

// info 凭据来源（显式 API Key 或 OAuth 凭据）
export interface OmpCredentialSource {
  // info 显式配置的 API Key
  apiKey?: string;
  // info OAuth 凭据
  oauth?: OmpOAuthCredential;
}

// info 凭据跳过原因
export type OmpCredentialSkipReason =
  | 'missing_credentials'
  | 'oauth_token_expired'
  | 'oauth_token_expired_requires_refresh';

// info 凭据门控结论
export interface OmpCredentialDecision {
  // info 结论：ready 表示有可用凭据，skipped 表示不可发起真实请求
  status: 'ready' | 'skipped';
  // info 跳过原因（skipped 时存在）
  reason?: OmpCredentialSkipReason;
  // info 命中的鉴权方式
  authMode?: OmpProviderAuthMode;
  // info 凭据来源
  source?: 'api_key' | 'oauth';
  // info 脱敏凭据（仅用于展示/日志）
  maskedCredential?: string;
  // info 真实凭据原值（仅供请求层即时使用，禁止持久化或打印）
  secret?: string;
}

// info 凭据门控入参
export interface OmpCredentialGateInput {
  // info Provider 定义
  definition: OmpProviderDefinition;
  // info 凭据来源
  source?: OmpCredentialSource;
  // info 环境变量快照
  env?: OmpEnv;
  // info 当前时间（缺省 Date.now）
  now?: number;
  // info 借用登录同步只读视图（显式 OAuth 缺省时回落到借用登录）
  lent?: OmpLentCredentialView;
}

// info 脱敏密钥：保留首尾 4 位，短密钥全掩码
function maskCredential(value: string): string {
  if (value.length <= 8) {
    return '*'.repeat(value.length);
  }
  return `${value.slice(0, 4)}${'*'.repeat(value.length - 8)}${value.slice(-4)}`;
}

// info 读取非空字符串
function readNonEmpty(value: string | undefined): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed ? trimmed : undefined;
}

// info 判定 OAuth 凭据是否可立即使用
function evaluateOAuth(
  definition: OmpProviderDefinition,
  credential: OmpOAuthCredential | undefined,
  now: number,
): OmpCredentialDecision | undefined {
  const accessToken = readNonEmpty(credential?.accessToken);
  if (!accessToken) {
    return undefined;
  }
  const oauthMode = definition.authModes.find(
    (mode) => mode === 'oauth_browser' || mode === 'oauth_device' || mode === 'oauth_paste',
  );
  if (!oauthMode) {
    return undefined;
  }
  const expiresAt = credential?.expiresAt;
  if (typeof expiresAt === 'number' && expiresAt <= now) {
    return {
      status: 'skipped',
      reason: readNonEmpty(credential?.refreshToken)
        ? 'oauth_token_expired_requires_refresh'
        : 'oauth_token_expired',
      authMode: oauthMode,
      source: 'oauth',
      maskedCredential: maskCredential(accessToken),
    };
  }
  return {
    status: 'ready',
    authMode: oauthMode,
    source: 'oauth',
    maskedCredential: maskCredential(accessToken),
    secret: accessToken,
  };
}

// info 评估 Provider 凭据：显式 Key → 环境变量 Key → OAuth 有效令牌
export function evaluateOmpProviderCredential(
  input: OmpCredentialGateInput,
): OmpCredentialDecision {
  const { definition } = input;
  const now = input.now ?? Date.now();

  const explicitApiKey = readNonEmpty(input.source?.apiKey);
  if (explicitApiKey && definition.authModes.includes('api_key')) {
    return {
      status: 'ready',
      authMode: 'api_key',
      source: 'api_key',
      maskedCredential: maskCredential(explicitApiKey),
      secret: explicitApiKey,
    };
  }

  const envApiKey = findOmpProviderEnvApiKey(definition, input.env ?? process.env);
  if (envApiKey && definition.authModes.includes('api_key')) {
    return {
      status: 'ready',
      authMode: 'api_key',
      source: 'api_key',
      maskedCredential: maskCredential(envApiKey.apiKey),
      secret: envApiKey.apiKey,
    };
  }

  const oauthDecision = evaluateOAuth(
    definition,
    input.source?.oauth ?? input.lent?.resolve(definition.id, now),
    now,
  );
  if (oauthDecision) {
    return oauthDecision;
  }

  return { status: 'skipped', reason: 'missing_credentials' };
}
