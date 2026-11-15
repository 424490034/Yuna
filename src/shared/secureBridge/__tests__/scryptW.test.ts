import { scryptSync } from 'node:crypto';
import { os2ip, ProtocolViolationError } from '../canonical';
import { LABEL_W_SALT, PROTOCOL_ID } from '../protocol';
import { deriveW, PairingFailedError } from '../scryptW';
import { EDWARDS25519_GROUP } from '../spake2';

/** 用宿主 scrypt 计算独立对照值 */
function expectedW(code: string, nonce: string, order: bigint): bigint {
  const salt = Buffer.concat([
    Buffer.from(PROTOCOL_ID),
    Buffer.from(LABEL_W_SALT),
    Buffer.from(nonce),
  ]);
  const digest = scryptSync(Buffer.from(code), salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
  return os2ip(new Uint8Array(digest)) % order;
}

describe('配对码派生 w', () => {
  const order = EDWARDS25519_GROUP.order;
  const code = '0400F105';
  const nonce = 'pair-nonce-0001';

  it('与独立 scrypt 计算结果一致', () => {
    expect(deriveW(code, nonce, order)).toBe(expectedW(code, nonce, order));
  });

  it('重复调用结果稳定且落在 [1, order) 内', () => {
    const first = deriveW(code, nonce, order);
    const second = deriveW(code, nonce, order);
    expect(first).toBe(second);
    expect(first > 0n).toBe(true);
    expect(first < order).toBe(true);
  });

  it('配对码或随机串变化会得到不同标量', () => {
    const base = deriveW(code, nonce, order);
    expect(deriveW('0400F106', nonce, order)).not.toBe(base);
    expect(deriveW(code, 'pair-nonce-0002', order)).not.toBe(base);
  });

  it('拒绝非 ASCII 输入与非法 order', () => {
    expect(() => deriveW('配对码', nonce, order)).toThrow(ProtocolViolationError);
    expect(() => deriveW(code, '随机串', order)).toThrow(ProtocolViolationError);
    expect(() => deriveW(code, nonce, 0n)).toThrow(PairingFailedError);
  });
});
