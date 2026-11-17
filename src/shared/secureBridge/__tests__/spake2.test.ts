import { ProtocolViolationError } from '../canonical';
import { deriveW } from '../scryptW';
import {
  computePublicA,
  computePublicB,
  drawScalar,
  EDWARDS25519_GROUP,
  IdentityKError,
  sharedFromA,
  sharedFromB,
} from '../spake2';

/** 把标量编码为 32 字节大端序 */
function scalarBytes(value: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let remaining = value;
  for (let i = 31; i >= 0; i -= 1) {
    out[i] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  return out;
}

/** 十六进制转字节数组 */
function hexToBytes(text: string): Uint8Array {
  return new Uint8Array(
    text.match(/.{2}/g)?.map((pair) => Number.parseInt(pair, 16)) ?? [],
  );
}

/** 字节数组转十六进制 */
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('SPAKE2 共享秘密', () => {
  const group = EDWARDS25519_GROUP;
  const w = deriveW('0400F105', 'pair-nonce-0001', group.order);
  const x = 0x1234n;
  const y = 0x5678n;

  it('双方对同一配对得到相同共享秘密', () => {
    const pA = computePublicA(w, x);
    const pB = computePublicB(w, y);
    expect(pA).toHaveLength(32);
    expect(pB).toHaveLength(32);
    const fromA = sharedFromA({ w, x, peerShare: pB });
    const fromB = sharedFromB({ w, y, peerShare: pA });
    expect(fromA).toHaveLength(32);
    expect(bytesToHex(fromA)).toBe(bytesToHex(fromB));
  });

  it('错误配对码导致共享秘密不一致', () => {
    const wrongW = deriveW('0400F106', 'pair-nonce-0001', group.order);
    const pB = computePublicB(w, y);
    expect(bytesToHex(sharedFromA({ w: wrongW, x, peerShare: pB }))).not.toBe(
      bytesToHex(sharedFromA({ w, x, peerShare: pB })),
    );
  });

  it('对端份额驱动 K 为单位元时拒绝', () => {
    const pB = group.encodePoint(group.N.multiply(w));
    const pA = group.encodePoint(group.M.multiply(w));
    expect(() => sharedFromA({ w, x, peerShare: pB })).toThrow(IdentityKError);
    expect(() => sharedFromB({ w, y, peerShare: pA })).toThrow(IdentityKError);
  });

  it('拒绝非规范或长度错误的份额', () => {
    const nonCanonical = new Uint8Array(32).fill(0xff);
    expect(() => sharedFromA({ w, x, peerShare: nonCanonical })).toThrow(
      ProtocolViolationError,
    );
    expect(() => sharedFromA({ w, x, peerShare: new Uint8Array(31) })).toThrow(
      ProtocolViolationError,
    );
  });

  it('清除对端份额中的低阶扭结分量', () => {
    const torsion = group.Point.fromBytes(
      hexToBytes('26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05'),
    );
    expect(torsion.multiplyUnsafe(8n).is0()).toBe(true);
    expect(torsion.multiplyUnsafe(4n).is0()).toBe(false);
    const honestA = computePublicA(w, x);
    const honestB = computePublicB(w, y);
    const expected = sharedFromA({ w, x, peerShare: honestB });
    const taintedB = group.encodePoint(
      group.Point.fromBytes(honestB).add(torsion),
    );
    const taintedA = group.encodePoint(
      group.Point.fromBytes(honestA).add(torsion),
    );
    expect(bytesToHex(sharedFromA({ w, x, peerShare: taintedB }))).toBe(
      bytesToHex(expected),
    );
    expect(bytesToHex(sharedFromB({ w, y, peerShare: taintedA }))).toBe(
      bytesToHex(expected),
    );
  });
});

describe('SPAKE2 标量绘制', () => {
  const order = EDWARDS25519_GROUP.order;

  it('对 0、order 与 order 以上重新采样', () => {
    const queue = [
      scalarBytes(order + 1n),
      scalarBytes(order),
      scalarBytes(0n),
      scalarBytes(7n),
    ];
    let draws = 0;
    const rng = (): Uint8Array => {
      draws += 1;
      return queue.shift() as Uint8Array;
    };
    expect(drawScalar(order, rng)).toBe(7n);
    expect(draws).toBe(4);
  });

  it('每次要求 32 字节且拒绝短绘制', () => {
    const widths: number[] = [];
    expect(
      drawScalar(order, (length) => {
        widths.push(length);
        return scalarBytes(9n);
      }),
    ).toBe(9n);
    expect(widths).toEqual([32]);
    expect(() => drawScalar(order, () => new Uint8Array(31))).toThrow(
      ProtocolViolationError,
    );
  });
});
