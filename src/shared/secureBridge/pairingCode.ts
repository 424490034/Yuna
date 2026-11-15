// 配对码的生成、显示与输入归一化
// 配对码即口令，任何形式的日志都不得输出

import { os2ip, ProtocolViolationError } from './canonical';

/** Crockford base32 字母表，排除 I、L、O、U */
export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 由 40 位熵生成 8 位配对码 */
export function generatePairingCode(random5: Uint8Array): string {
  if (random5.length !== 5) {
    throw new ProtocolViolationError(
      'generatePairingCode requires exactly 5 bytes of entropy',
    );
  }
  const bits = os2ip(random5);
  let code = '';
  for (let group = 7; group >= 0; group -= 1) {
    const index = Number((bits >> BigInt(group * 5)) & 0b11111n);
    code += CROCKFORD_ALPHABET[index];
  }
  return code;
}

/** 将 8 位配对码显示为 XXXX-XXXX */
export function formatPairingCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4, 8)}`;
}

/** 归一化用户输入；无法得到 8 位合法符号时返回 null */
export function normalizePairingCode(input: string): string | null {
  const normalized = input
    .replace(/[- ]/g, '')
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/I/g, '1')
    .replace(/L/g, '1');
  if (normalized.length !== 8) {
    return null;
  }
  for (const symbol of normalized) {
    if (!CROCKFORD_ALPHABET.includes(symbol)) {
      return null;
    }
  }
  return normalized;
}
