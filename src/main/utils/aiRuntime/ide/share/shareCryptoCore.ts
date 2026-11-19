/**
 * 分享包加密核心
 *
 * 口径：
 * - 口令经 PBKDF2-SHA256 派生 256 位密钥，每次密封使用独立盐与 IV；
 * - 密文布局为「盐 16B + IV 12B + GCM tag 16B + 密文」，整体走 base64url；
 * - 校验和按密文整体计算，先校验后解密，篡改与错口令可区分。
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  pbkdf2Sync,
  randomBytes,
} from 'node:crypto';

/** 加密包格式版本 */
export const SHARE_ENCRYPTED_VERSION = 2;

/** PBKDF2 迭代次数 */
const KDF_ITERATIONS = 100_000;

/** 盐字节数 */
const SALT_BYTES = 16;

/** IV 字节数 */
const IV_BYTES = 12;

/** GCM tag 字节数 */
const TAG_BYTES = 16;

/** 派生密钥字节数 */
const KEY_BYTES = 32;

/**
 * 计算内容校验和
 *
 * @param value 内容
 * @returns sha256 十六进制
 */
export function shareChecksum(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * 加密分享明文
 *
 * @param plaintext 明文
 * @param passphrase 口令
 * @returns 盐 + IV + tag + 密文
 */
export function sealShareCipher(plaintext: Buffer, passphrase: string): Buffer {
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = pbkdf2Sync(passphrase, salt, KDF_ITERATIONS, KEY_BYTES, 'sha256');
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([salt, iv, cipher.getAuthTag(), encrypted]);
}

/**
 * 解密分享密文
 *
 * @param bundle 盐 + IV + tag + 密文
 * @param passphrase 口令
 * @returns 明文
 */
export function openShareCipher(bundle: Buffer, passphrase: string): Buffer {
  const headerBytes = SALT_BYTES + IV_BYTES + TAG_BYTES;
  if (bundle.byteLength <= headerBytes) {
    throw new Error('encrypted payload too short');
  }
  const salt = bundle.subarray(0, SALT_BYTES);
  const iv = bundle.subarray(SALT_BYTES, SALT_BYTES + IV_BYTES);
  const tag = bundle.subarray(SALT_BYTES + IV_BYTES, headerBytes);
  const encrypted = bundle.subarray(headerBytes);
  const key = pbkdf2Sync(passphrase, salt, KDF_ITERATIONS, KEY_BYTES, 'sha256');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}
