import { createPublicKey } from 'node:crypto';

/** 可信插件公钥 */
export interface TrustedPluginKey {
  /** 密钥标识 */
  keyId: string;
  /** Ed25519 公钥（PEM） */
  publicKey: string;
  /** 生效时间（ISO 8601），省略表示立即生效 */
  notBefore?: string;
  /** 失效时间（ISO 8601，不含），省略表示长期有效 */
  notAfter?: string;
  /** 撤销时间（ISO 8601），达到该时间后密钥失效 */
  revokedAt?: string;
}

/** 可信密钥生命周期状态 */
export type TrustedKeyState = 'active' | 'not-yet-valid' | 'expired' | 'revoked';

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
 * 读取可选时间戳
 * @param value 原始值
 * @param field 字段名
 * @returns ISO 时间字符串或 undefined
 */
const readOptionalTimestamp = (
  value: unknown,
  field: string,
): string | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new Error(`可信密钥字段 ${field} 必须为 ISO 8601 时间`);
  }
  return value;
};

/**
 * 评估可信密钥在指定时间是否可用
 * @param key 可信密钥
 * @param now 当前时间
 * @returns 生命周期状态
 */
export const evaluateTrustedKey = (
  key: TrustedPluginKey,
  now = Date.now(),
): TrustedKeyState => {
  if (key.revokedAt && now >= Date.parse(key.revokedAt)) {
    return 'revoked';
  }
  if (key.notBefore && now < Date.parse(key.notBefore)) {
    return 'not-yet-valid';
  }
  if (key.notAfter && now >= Date.parse(key.notAfter)) {
    return 'expired';
  }
  return 'active';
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
    const notBefore = readOptionalTimestamp(item.notBefore, 'notBefore');
    const notAfter = readOptionalTimestamp(item.notAfter, 'notAfter');
    const revokedAt = readOptionalTimestamp(item.revokedAt, 'revokedAt');
    const key: TrustedPluginKey = { keyId, publicKey };
    if (notBefore) {
      key.notBefore = notBefore;
    }
    if (notAfter) {
      key.notAfter = notAfter;
    }
    if (revokedAt) {
      key.revokedAt = revokedAt;
    }
    result.push(key);
  });
  return result;
};
