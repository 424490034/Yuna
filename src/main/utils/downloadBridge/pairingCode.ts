import crypto from 'node:crypto';
import { PAIRING_CODE_LENGTH } from './constants';

/** Crockford Base32 字符集（排除 I、L、O、U） */
const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 配对码校验表达式 */
const PAIRING_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{8}$/;

/**
 * 生成一次性配对码
 * 5 个随机字节拆成 8 个 5 bit 分组
 * @param randomBytes 随机字节工厂（便于测试注入）
 * @returns 8 位标准配对码
 */
export const generatePairingCode = (
  randomBytes: (size: number) => Buffer = crypto.randomBytes,
): string => {
  const bytes = randomBytes(PAIRING_CODE_LENGTH - 3);
  let bits = 0;
  let bitCount = 0;
  let code = '';
  for (const byte of bytes) {
    bits = (bits << 8) | byte;
    bitCount += 8;
    while (bitCount >= 5) {
      bitCount -= 5;
      const index = (bits >>> bitCount) & 0x1f;
      code += CROCKFORD_ALPHABET[index];
      if (code.length >= PAIRING_CODE_LENGTH) {
        return code;
      }
    }
  }
  return code.padEnd(PAIRING_CODE_LENGTH, CROCKFORD_ALPHABET[0]);
};

/**
 * 规范化用户输入的配对码
 * 去除连字符与空格，统一大写，并映射易混淆字符
 * @param input 用户输入
 * @returns 规范化配对码，非法时返回 null
 */
export const normalizePairingCode = (input: string): string | null => {
  const normalized = input
    .replace(/[\s-]/g, '')
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return PAIRING_CODE_PATTERN.test(normalized) ? normalized : null;
};

/**
 * 格式化配对码用于展示
 * @param code 标准配对码
 * @returns 分组展示文本
 */
export const formatPairingCode = (code: string): string =>
  `${code.slice(0, 4)}-${code.slice(4)}`;

/**
 * 常量时间比较两个配对码
 * @param left 左侧配对码
 * @param right 右侧配对码
 * @returns 是否一致
 */
export const safeEqualCode = (left: string, right: string): boolean => {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
};
