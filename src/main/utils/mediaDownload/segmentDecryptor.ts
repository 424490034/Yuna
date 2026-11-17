import { createDecipheriv } from 'node:crypto';

/** AES-128 密钥长度 */
const AES_KEY_BYTES = 16;

/** AES 初始向量长度 */
const AES_IV_BYTES = 16;

/** 密钥抓取器 */
export type SegmentKeyFetcher = (uri: string) => Promise<Buffer>;

/**
 * 由分片序号生成初始向量
 * @param sequence 分片序号
 * @returns 16 字节大端初始向量
 */
export const sequenceIv = (sequence: number): Buffer => {
  const buffer = Buffer.alloc(AES_IV_BYTES);
  buffer.writeBigUInt64BE(BigInt(Math.max(0, Math.trunc(sequence))), 8);
  return buffer;
};

/**
 * 将十六进制初始向量转为字节
 * @param hex 十六进制文本
 * @returns 16 字节初始向量
 */
export const parseIvHex = (hex: string): Buffer => {
  const clean = hex.replace(/^0x/i, '').padStart(32, '0');
  if (!/^[0-9a-fA-F]{32}$/.test(clean)) {
    throw new Error('AES-128 初始向量不合法');
  }
  return Buffer.from(clean, 'hex');
};

/**
 * 分段解密器
 * 缓存密钥，兼容带与不带 PKCS7 填充的分片
 */
export class SegmentDecryptor {
  /** 密钥缓存 */
  #keyCache = new Map<string, Promise<Buffer>>();
  /** 密钥抓取器 */
  #fetchKey: SegmentKeyFetcher;

  /**
   * @param fetchKey 密钥抓取器（测试可注入）
   */
  constructor(fetchKey: SegmentKeyFetcher) {
    this.#fetchKey = fetchKey;
  }

  /**
   * 解密单个分片
   * @param ciphertext 密文
   * @param key 16 字节密钥
   * @param iv 16 字节初始向量
   * @returns 明文
   */
  decrypt(ciphertext: Buffer, key: Buffer, iv: Buffer): Buffer {
    if (key.length !== AES_KEY_BYTES) {
      throw new Error(`AES-128 密钥长度必须为 16 字节，实际 ${key.length}`);
    }
    if (iv.length !== AES_IV_BYTES) {
      throw new Error(`AES-128 初始向量长度必须为 16 字节，实际 ${iv.length}`);
    }
    try {
      const decipher = createDecipheriv('aes-128-cbc', key, iv);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch (error) {
      const message = error instanceof Error ? error.message.toLowerCase() : '';
      if (!message.includes('bad decrypt') && !message.includes('final block')) {
        throw error;
      }
      const decipher = createDecipheriv('aes-128-cbc', key, iv);
      decipher.setAutoPadding(false);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }
  }

  /**
   * 读取并缓存密钥
   * @param uri 密钥地址
   * @returns 16 字节密钥
   */
  async getKey(uri: string): Promise<Buffer> {
    const cached = this.#keyCache.get(uri);
    if (cached) {
      return cached;
    }
    const pending = this.#fetchKey(uri).then((key) => {
      if (key.length !== AES_KEY_BYTES) {
        throw new Error('AES-128 密钥必须为 16 字节');
      }
      return key;
    });
    this.#keyCache.set(uri, pending);
    try {
      return await pending;
    } catch (error) {
      this.#keyCache.delete(uri);
      throw error;
    }
  }
}
