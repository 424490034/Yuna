// 配对码到 SPAKE2 口令标量的派生
// 配对码本身即口令，任何形式的日志都不得输出

import { scrypt } from '@noble/hashes/scrypt.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { assertAscii, concat, os2ip } from './canonical';
import { LABEL_W_SALT, PROTOCOL_ID } from './protocol';

/** 配对码派生失败时抛出 */
export class PairingFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PairingFailedError';
  }
}

/** 口令派生参数：N=16384，r=8，p=1，输出 64 字节 */
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, dkLen: 64 } as const;

/**
 * 派生 w = OS2IP(scrypt(配对码, 盐, 参数)) mod order。
 * 盐由协议标识、派生标签与配对随机串依次拼接而成。
 */
export function deriveW(
  codeNormalized: string,
  pairNonce: string,
  order: bigint,
): bigint {
  assertAscii(codeNormalized, 'codeNormalized');
  assertAscii(pairNonce, 'pairNonce');
  if (order <= 0n) {
    throw new PairingFailedError('order must be positive');
  }
  const salt = concat(
    utf8ToBytes(PROTOCOL_ID),
    utf8ToBytes(LABEL_W_SALT),
    utf8ToBytes(pairNonce),
  );
  const digest = scrypt(utf8ToBytes(codeNormalized), salt, SCRYPT_PARAMS);
  const w = os2ip(digest) % order;
  if (w === 0n) {
    throw new PairingFailedError('derived w is zero');
  }
  return w;
}
