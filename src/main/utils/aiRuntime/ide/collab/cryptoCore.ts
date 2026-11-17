/**
 * 房间口令派生、校验与 AES-256-GCM 信封。
 * 口令只用于派生密钥，任何日志与 HTTP 响应都不得出现明文口令或密钥。
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import { COLLAB_MAX_DISPLAY_NAME_CHARS } from './types';

/** AES-GCM 算法名 */
const AES_ALGORITHM = 'aes-256-gcm';

/** 初始向量长度 */
const IV_LENGTH = 12;

/** 认证标签长度 */
const TAG_LENGTH = 16;

/** 派生密钥长度 */
const KEY_LENGTH = 32;

/** scrypt 盐长度 */
const SALT_LENGTH = 16;

/** 口令派生结果 */
export interface CollabRoomSecrets {
  /** base64 盐 */
  salt: string;
  /** 口令校验值（HMAC 十六进制） */
  verifier: string;
  /** 派生密钥（仅驻留内存） */
  key: Buffer;
}

/** 派生密钥 */
function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return scryptSync(passphrase, salt, KEY_LENGTH);
}

/** 计算口令校验值 */
export function buildRoomVerifier(key: Buffer): string {
  return createHmac('sha256', key).update('collab-room-verifier').digest('hex');
}

/** 按房间盐派生密钥（relay guest 收到盐后本地派生） */
export function deriveRoomKey(passphrase: string, saltBase64: string): Buffer {
  return deriveKey(passphrase.trim(), Buffer.from(saltBase64, 'base64'));
}

/** 口令非空时创建房间密钥材料 */
export function createRoomSecrets(passphrase?: string): CollabRoomSecrets | undefined {
  const secret = passphrase?.trim();
  if (!secret) {
    return undefined;
  }
  const salt = randomBytes(SALT_LENGTH);
  const key = deriveKey(secret, salt);
  return { salt: salt.toString('base64'), verifier: buildRoomVerifier(key), key };
}

/** 校验口令是否匹配房间密钥材料 */
export function verifyRoomPassphrase(passphrase: string | undefined, secrets: CollabRoomSecrets): boolean {
  const secret = passphrase?.trim() ?? '';
  if (!secret) {
    return false;
  }
  const salt = Buffer.from(secrets.salt, 'base64');
  const candidate = buildRoomVerifier(deriveKey(secret, salt));
  const expected = Buffer.from(secrets.verifier, 'hex');
  const actual = Buffer.from(candidate, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** 用房间密钥密封 JSON 值，输出 base64(iv + ciphertext + tag) */
export function sealJson(key: Buffer, value: unknown): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(AES_ALGORITHM, key, iv);
  const plaintext = Buffer.from(JSON.stringify(value), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, ciphertext, tag]).toString('base64');
}

/** 解封 base64 信封；口令错误或数据损坏时抛错 */
export function openJson<T>(key: Buffer, sealed: string): T {
  const payload = Buffer.from(sealed, 'base64');
  if (payload.length <= IV_LENGTH + TAG_LENGTH) {
    throw new Error('协作信封长度非法');
  }
  const iv = payload.subarray(0, IV_LENGTH);
  const tag = payload.subarray(payload.length - TAG_LENGTH);
  const ciphertext = payload.subarray(IV_LENGTH, payload.length - TAG_LENGTH);
  const decipher = createDecipheriv(AES_ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8')) as T;
}

/** 规范化显示名：去控制字符、裁剪长度、空值回落 guest */
export function normalizeDisplayName(value: unknown): string {
  const raw = typeof value === 'string' ? value : '';
  // 逐字符过滤控制字符，避免使用带 \x00-\x1f 的禁用正则
  const cleaned = Array.from(raw)
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return code >= 32 && code !== 127;
    })
    .join('')
    .trim();
  if (!cleaned) {
    return 'guest';
  }
  return cleaned.slice(0, COLLAB_MAX_DISPLAY_NAME_CHARS);
}
