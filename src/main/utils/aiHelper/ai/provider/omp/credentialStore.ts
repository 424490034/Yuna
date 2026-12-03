// info OMP OAuth 凭据持久化：强制 safeStorage 加密，不可用时明确失败且不落明文

import { safeStorage } from 'electron';
import { StoreStorageKey } from '../../../../../consts';
import { store } from '../../../../nodeServer/store/basicsModel';
import type { OmpOAuthCredential } from './credentialGate';

// info 密文前缀（仅接受带前缀的编码值）
const SAFE_PREFIX = 'safe:';

// info 凭据存储失败原因
export type OmpOAuthCredentialStoreError =
  | 'safe-storage-unavailable'
  | 'encrypt-failed'
  | 'decrypt-failed';

// info 保存结果（失败时不写入存储）
export interface OmpOAuthCredentialSaveResult {
  // info 是否保存成功
  ok: boolean;
  // info 失败原因
  error?: OmpOAuthCredentialStoreError;
}

// info 凭据存储接口（测试可注入内存实现）
export interface OmpOAuthCredentialStore {
  // info 读取指定 Provider 的凭据
  load: (providerId: string) => OmpOAuthCredential | undefined;
  // info 保存指定 Provider 的凭据
  save: (
    providerId: string,
    credential: OmpOAuthCredential,
  ) => OmpOAuthCredentialSaveResult;
  // info 移除指定 Provider 的凭据
  remove: (providerId: string) => void;
}

// info safeStorage 是否可用（app ready 后且系统支持）
function isSafeStorageAvailable(): boolean {
  try {
    return (
      typeof safeStorage !== 'undefined' &&
      safeStorage.isEncryptionAvailable()
    );
  } catch {
    return false;
  }
}

// info 读取全部已存值（键为 Provider id）
function readAll(): Record<string, string> {
  return store.get<Record<string, string>>(StoreStorageKey.OmpOAuthCredentialsStore) ?? {};
}

// info 写入全部值
function writeAll(values: Record<string, string>): void {
  store.set(StoreStorageKey.OmpOAuthCredentialsStore, values);
}

// info 将凭据编码为 safeStorage 密文（失败返回错误，不返回明文）
function encodeCredential(
  credential: OmpOAuthCredential,
): { value?: string; error?: OmpOAuthCredentialStoreError } {
  if (!isSafeStorageAvailable()) {
    return { error: 'safe-storage-unavailable' };
  }
  try {
    const cipher = safeStorage.encryptString(JSON.stringify(credential));
    return { value: `${SAFE_PREFIX}${cipher.toString('base64')}` };
  } catch {
    return { error: 'encrypt-failed' };
  }
}

// info 将落盘值解码为凭据（非密文或解密失败返回 undefined）
function decodeCredential(value: string): OmpOAuthCredential | undefined {
  if (!value || !value.startsWith(SAFE_PREFIX)) {
    return undefined;
  }
  if (!isSafeStorageAvailable()) {
    return undefined;
  }
  try {
    const raw = safeStorage.decryptString(
      Buffer.from(value.slice(SAFE_PREFIX.length), 'base64'),
    );
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return undefined;
    }
    const record = parsed as Record<string, unknown>;
    const accessToken =
      typeof record.accessToken === 'string' ? record.accessToken : '';
    if (!accessToken) {
      return undefined;
    }
    return {
      accessToken,
      ...(typeof record.refreshToken === 'string'
        ? { refreshToken: record.refreshToken }
        : {}),
      ...(typeof record.expiresAt === 'number'
        ? { expiresAt: record.expiresAt }
        : {}),
    };
  } catch {
    return undefined;
  }
}

// info 默认凭据存储（safeStorage + electron-store）
export const ompOAuthCredentialStore: OmpOAuthCredentialStore = {
  load(providerId) {
    const encoded = readAll()[providerId];
    return typeof encoded === 'string' ? decodeCredential(encoded) : undefined;
  },
  save(providerId, credential) {
    const encoded = encodeCredential(credential);
    if (!encoded.value) {
      return { ok: false, error: encoded.error ?? 'encrypt-failed' };
    }
    writeAll({ ...readAll(), [providerId]: encoded.value });
    return { ok: true };
  },
  remove(providerId) {
    const values = readAll();
    if (!Object.prototype.hasOwnProperty.call(values, providerId)) {
      return;
    }
    delete values[providerId];
    writeAll(values);
  },
};
