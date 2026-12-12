// info 借用登录的纯工具：稳定行 id、凭据序列化/比较、身份键、远端脱敏

import type { OmpOAuthCredential } from './credentialGate';
import {
  LentCredentialUnavailableError,
  LENT_ID_BASE,
  LENT_ID_MASK,
  LENT_REFRESH_SENTINEL,
  type LentOAuthCredential,
  type SourcedOAuthCredential,
} from './credentialSourceTypes';

// info 参与身份识别的凭据形状（可能携带可选 identity）
type IdentityBearing = OmpOAuthCredential & { identity?: string };

// info 把源凭据转成借用行凭据；无可用令牌返回 undefined
export function lendCredential(credential: SourcedOAuthCredential): LentOAuthCredential | undefined {
  const expiresAt = credential.expiresAt;
  if (!credential.accessToken || typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) {
    return undefined;
  }
  return {
    accessToken: credential.accessToken,
    expiresAt,
    refreshToken: LENT_REFRESH_SENTINEL,
    ...(credential.identity ? { identity: credential.identity } : {}),
  };
}

// info 构造借用登录的临时失败（永不判定为确定性失败）
export function lentUnavailable(
  provider: string,
  reason: string,
  cause?: unknown,
): LentCredentialUnavailableError {
  return new LentCredentialUnavailableError(provider, reason, cause === undefined ? undefined : { cause });
}

// info FNV-1a 64 位偏移基准
const FNV_OFFSET = 0xcbf29ce484222325n;

// info FNV-1a 64 位质数
const FNV_PRIME = 0x100000001b3n;

// info 64 位无符号掩码
const UINT64_MASK = 0xffff_ffff_ffff_ffffn;

// info 稳定行 id：同 provider + key 在每个进程得到相同值，落在借用区间
export function lentId(provider: string, key: string): number {
  const input = `${provider}\u0000${key}`;
  let hash = FNV_OFFSET;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= BigInt(input.charCodeAt(index));
    hash = (hash * FNV_PRIME) & UINT64_MASK;
  }
  return LENT_ID_BASE + Number(hash & LENT_ID_MASK);
}

// info 判断 id 是否属于借用登录（而非存储行）
export function isLentId(id: number): boolean {
  return id >= LENT_ID_BASE;
}

// info 判断两个凭据是否一致（access/expires/identity 相同）
export function ompCredentialEquals(
  left: IdentityBearing,
  right: IdentityBearing,
): boolean {
  return (
    left.accessToken === right.accessToken &&
    left.expiresAt === right.expiresAt &&
    left.identity === right.identity
  );
}

// info 序列化凭据为可比较字符串（供 compare-and-set 使用）
export function serializeOmpCredential(
  provider: string,
  credential: IdentityBearing,
): string {
  return [
    provider,
    credential.accessToken ?? '',
    String(credential.expiresAt ?? ''),
    credential.identity ?? '',
  ].join('\u0000');
}

// info 判断凭据是否匹配期望序列化值（compare-and-set 语义）
export function credentialDataMatches(
  provider: string,
  credential: IdentityBearing,
  expectedData: string,
): boolean {
  return serializeOmpCredential(provider, credential) === expectedData;
}

// info 解析凭据身份键；无 identity 返回 undefined（不做去重）
export function resolveCredentialIdentityKey(
  provider: string,
  credential: IdentityBearing,
): string | undefined {
  const identity =
    typeof credential.identity === 'string' ? credential.identity.trim() : '';
  return identity ? `${provider}\u0000${identity}` : undefined;
}

// info 远端脱敏：剔除 refresh / DPoP 私钥 / Kiro secret，任何情况下不进远端快照
export function redactForRemote(credential: SourcedOAuthCredential): SourcedOAuthCredential {
  const copy: Record<string, unknown> = { ...credential };
  delete copy.refreshToken;
  delete copy.dpopKey;
  delete copy.kiroClientSecret;
  return copy as SourcedOAuthCredential;
}
