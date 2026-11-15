import { createCipheriv } from 'node:crypto';
import {
  parseIvHex,
  SegmentDecryptor,
  sequenceIv,
} from '../segmentDecryptor';

/** 测试密钥 */
const KEY = Buffer.from('00112233445566778899aabbccddeeff', 'hex');

/** 测试初始向量 */
const IV = Buffer.from('0102030405060708090a0b0c0d0e0f10', 'hex');

/**
 * 加密测试文本
 * @param plaintext 明文
 * @returns 密文
 */
const encrypt = (plaintext: Buffer): Buffer => {
  const cipher = createCipheriv('aes-128-cbc', KEY, IV);
  return Buffer.concat([cipher.update(plaintext), cipher.final()]);
};

describe('分段解密', () => {
  it('解密 AES-128 CBC 分片', async () => {
    const plaintext = Buffer.from('media-segment-payload');
    const decryptor = new SegmentDecryptor(async () => KEY);
    const key = await decryptor.getKey('https://cdn.example.com/key');
    expect(decryptor.decrypt(encrypt(plaintext), key, IV).equals(plaintext)).toBe(
      true,
    );
  });

  it('缓存密钥并拒绝非 16 字节密钥', async () => {
    const fetchKey = jest.fn(async () => KEY);
    const decryptor = new SegmentDecryptor(fetchKey);
    await decryptor.getKey('https://cdn.example.com/key');
    await decryptor.getKey('https://cdn.example.com/key');
    expect(fetchKey).toHaveBeenCalledTimes(1);

    const invalid = new SegmentDecryptor(async () => Buffer.from('short'));
    await expect(
      invalid.getKey('https://cdn.example.com/bad'),
    ).rejects.toThrow('16 字节');
  });

  it('由序号生成 16 字节大端初始向量', () => {
    const iv = sequenceIv(258);
    expect(iv).toHaveLength(16);
    expect(iv.readUInt16BE(14)).toBe(258);
    expect(parseIvHex('0x01').readUInt8(15)).toBe(1);
  });

  it('拒绝非法初始向量文本', () => {
    expect(() => parseIvHex('zz')).toThrow('初始向量');
  });
});
