import { createPublicKey } from 'node:crypto';

/** 可信插件公钥 */
export interface TrustedPluginKey {
  /** 密钥标识 */
  keyId: string;
  /** Ed25519 公钥（PEM） */
  publicKey: string;
}

/** 密钥标识格式 */
const KEY_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取非空字符串 */
const readString = (value: unknown, field: string): string => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`可信密钥字段 ${field} 必须为非空字符串`);
  }
  return value;
};

/**
 * 解析可信密钥列表
 * @param value 原始 JSON
 * @returns 可信密钥
 */
export const parseTrustedKeys = (value: unknown): TrustedPluginKey[] => {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.keys)) {
    throw new Error('可信密钥文件格式不正确');
  }
  const result: TrustedPluginKey[] = [];
  const seen = new Set<string>();
  value.keys.forEach((item) => {
    if (!isRecord(item)) {
      throw new Error('可信密钥条目必须为对象');
    }
    const keyId = readString(item.keyId, 'keyId');
    if (!KEY_ID_PATTERN.test(keyId)) {
      throw new Error(`可信密钥标识不合法：${keyId}`);
    }
    if (seen.has(keyId)) {
      throw new Error(`可信密钥标识重复：${keyId}`);
    }
    if (item.algorithm !== 'ed25519') {
      throw new Error(`可信密钥算法不受支持：${String(item.algorithm)}`);
    }
    const publicKey = readString(item.publicKey, 'publicKey');
    try {
      createPublicKey(publicKey);
    } catch {
      throw new Error(`可信公钥不合法：${keyId}`);
    }
    seen.add(keyId);
    result.push({ keyId, publicKey });
  });
  return result;
};
