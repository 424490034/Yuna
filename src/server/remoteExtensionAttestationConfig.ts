// 远程扩展 attestation 受信密钥配置解析

import { createPublicKey } from 'node:crypto';
import { fromBase64Url } from '../shared/secureBridge';
import type {
  RemoteExtensionAttestationPolicy,
  RemoteExtensionAttestationPublicKey,
  RemoteExtensionAttestationSharedSecret,
} from './core/types';

/** attestation 密钥标识允许字符 */
const KEY_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
/** Ed25519 原始公钥字节数 */
const ED25519_KEY_BYTES = 32;
/** HMAC 共享密钥最小字节数 */
const HMAC_SECRET_MIN_BYTES = 32;

/** 解析逗号分隔列表 */
const parseList = (raw: string | undefined): string[] => {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
};

/** 拆分 keyId 与 base64url 值 */
const splitEntry = (entry: string): { keyId: string; encoded: string } => {
  const separator = entry.indexOf('=');
  const keyId = (separator === -1 ? 'default' : entry.slice(0, separator)).trim();
  const encoded = (separator === -1 ? entry : entry.slice(separator + 1)).trim();
  if (!KEY_ID_PATTERN.test(keyId) || encoded === '') {
    throw new Error(`attestation 密钥条目不合法：${entry}`);
  }
  return { keyId, encoded };
};

/** 解析受信 Ed25519 公钥列表 */
const parsePublicKeys = (
  raw: string | undefined,
): RemoteExtensionAttestationPublicKey[] => {
  const keys: RemoteExtensionAttestationPublicKey[] = [];
  for (const entry of parseList(raw)) {
    const { keyId, encoded } = splitEntry(entry);
    let bytes: Uint8Array;
    try {
      bytes = fromBase64Url(encoded);
      createPublicKey({
        key: { kty: 'OKP', crv: 'Ed25519', x: encoded },
        format: 'jwk',
      });
    } catch {
      throw new Error(`attestation 公钥不合法：${entry}`);
    }
    if (bytes.length !== ED25519_KEY_BYTES) {
      throw new Error(`attestation 公钥长度必须为 32 字节：${entry}`);
    }
    if (keys.some((key) => key.keyId === keyId)) {
      throw new Error(`attestation 公钥标识重复：${keyId}`);
    }
    keys.push({ keyId, publicKey: encoded });
  }
  return keys;
};

/** 解析受信 HMAC 共享密钥列表 */
const parseSharedSecrets = (
  raw: string | undefined,
): RemoteExtensionAttestationSharedSecret[] => {
  const secrets: RemoteExtensionAttestationSharedSecret[] = [];
  for (const entry of parseList(raw)) {
    const { keyId, encoded } = splitEntry(entry);
    let bytes: Uint8Array;
    try {
      bytes = fromBase64Url(encoded);
    } catch {
      throw new Error(`attestation 共享密钥不合法：${entry}`);
    }
    if (bytes.length < HMAC_SECRET_MIN_BYTES) {
      throw new Error(`attestation 共享密钥至少 32 字节：${entry}`);
    }
    if (secrets.some((secret) => secret.keyId === keyId)) {
      throw new Error(`attestation 共享密钥标识重复：${keyId}`);
    }
    secrets.push({ keyId, secret: encoded });
  }
  return secrets;
};

/**
 * 解析远程扩展 attestation 策略
 * @param env 环境变量集合
 * @returns 策略，未配置时返回 undefined
 */
export const parseRemoteExtensionAttestation = (
  env: NodeJS.ProcessEnv,
): RemoteExtensionAttestationPolicy | undefined => {
  const publicKeys = parsePublicKeys(
    env.YUNA_REMOTE_EXTENSION_ATTESTATION_PUBLIC_KEYS,
  );
  const sharedSecrets = parseSharedSecrets(
    env.YUNA_REMOTE_EXTENSION_ATTESTATION_SHARED_SECRET,
  );
  if (publicKeys.length === 0 && sharedSecrets.length === 0) {
    return undefined;
  }
  return { publicKeys, sharedSecrets };
};
