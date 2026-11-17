// edwards25519 上的 SPAKE2 点运算与共享秘密计算
// 所有标量与共享秘密均为敏感数据，本模块不产生任何日志

import { ed25519 } from '@noble/curves/ed25519.js';
import { os2ip, ProtocolViolationError } from './canonical';

/** 共享秘密 K 退化为单位元时抛出，表示本次尝试失败 */
export class IdentityKError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IdentityKError';
  }
}

/** SPAKE2 所需的点操作集合 */
export interface GroupPoint {
  add(other: GroupPoint): GroupPoint;
  subtract(other: GroupPoint): GroupPoint;
  multiply(scalar: bigint): GroupPoint;
  multiplyUnsafe(scalar: bigint): GroupPoint;
  is0(): boolean;
  toBytes(): Uint8Array;
}

/** SPAKE2 群参数集合 */
export interface Spake2Group {
  Point: {
    fromBytes(bytes: Uint8Array): GroupPoint;
    BASE: GroupPoint;
    Fn: { ORDER: bigint };
  };
  order: bigint;
  cofactor: bigint;
  M: GroupPoint;
  N: GroupPoint;
  encodePoint(point: GroupPoint): Uint8Array;
}

/** 固定的 edwards25519 群与掩码点常量 */
export const EDWARDS25519_GROUP: Spake2Group = {
  Point: ed25519.Point,
  order: ed25519.Point.Fn.ORDER,
  cofactor: 8n,
  M: ed25519.Point.fromHex(
    'd048032c6ea0b6d697ddc2e86bda85a33adac920f1bf18e1b0c6d166a5cecdaf',
  ),
  N: ed25519.Point.fromHex(
    'd3bfb518f44f3430f29d0c92af503865a1ed3281dc69b35dd868ba85f886c4ab',
  ),
  encodePoint: (point) => point.toBytes(),
};

/** 标量绘制宽度 */
const SCALAR_BYTES = 32;

/**
 * 通过拒绝采样从 [1, order) 均匀绘制标量。
 * 每次必须取满 32 字节，避免熵被静默削减。
 */
export function drawScalar(
  order: bigint,
  rng: (length: number) => Uint8Array,
): bigint {
  for (;;) {
    const bytes = rng(SCALAR_BYTES);
    if (bytes.length !== SCALAR_BYTES) {
      throw new ProtocolViolationError(
        'drawScalar requires exactly 32 bytes per draw',
      );
    }
    const candidate = os2ip(bytes);
    if (candidate !== 0n && candidate < order) {
      return candidate;
    }
  }
}

/** 计算客户端公开份额 pA = w·M + x·P */
export function computePublicA(w: bigint, x: bigint): Uint8Array {
  const group = EDWARDS25519_GROUP;
  return group.encodePoint(group.M.multiply(w).add(group.Point.BASE.multiply(x)));
}

/** 计算服务端公开份额 pB = w·N + y·P */
export function computePublicB(w: bigint, y: bigint): Uint8Array {
  const group = EDWARDS25519_GROUP;
  return group.encodePoint(group.N.multiply(w).add(group.Point.BASE.multiply(y)));
}

/** 客户端共享秘密计算参数 */
export interface ClientSharedInput {
  w: bigint;
  x: bigint;
  peerShare: Uint8Array;
}

/** 服务端共享秘密计算参数 */
export interface ServerSharedInput {
  w: bigint;
  y: bigint;
  peerShare: Uint8Array;
}

/** 计算客户端共享秘密 K = h·x·(pB − w·N) */
export function sharedFromA(input: ClientSharedInput): Uint8Array {
  const group = EDWARDS25519_GROUP;
  return sharedSecret(group, input.x, input.peerShare, group.N, input.w);
}

/** 计算服务端共享秘密 K = h·y·(pA − w·M) */
export function sharedFromB(input: ServerSharedInput): Uint8Array {
  const group = EDWARDS25519_GROUP;
  return sharedSecret(group, input.y, input.peerShare, group.M, input.w);
}

/** 先减去掩码再乘标量，最后单独做余因子清除 */
function sharedSecret(
  group: Spake2Group,
  scalar: bigint,
  peerShare: Uint8Array,
  mask: GroupPoint,
  w: bigint,
): Uint8Array {
  const point = decodePoint(group, peerShare);
  const diff = point.subtract(mask.multiply(w));
  const shared = diff.multiply(scalar).multiplyUnsafe(group.cofactor);
  if (shared.is0()) {
    throw new IdentityKError('SPAKE2 shared secret K is the identity element');
  }
  return group.encodePoint(shared);
}

/** 解码对端份额，非规范点统一转换为协议违规 */
function decodePoint(group: Spake2Group, bytes: Uint8Array): GroupPoint {
  try {
    return group.Point.fromBytes(bytes);
  } catch {
    throw new ProtocolViolationError(
      'peer share is not a canonical curve point encoding',
    );
  }
}

/** 将标量编码为固定 32 字节大端序 */
export function encodeScalar(w: bigint): Uint8Array {
  if (w < 0n) {
    throw new Error('w must be non-negative');
  }
  const out = new Uint8Array(SCALAR_BYTES);
  let remaining = w;
  for (let i = SCALAR_BYTES - 1; i >= 0; i -= 1) {
    out[i] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  if (remaining !== 0n) {
    throw new Error('w does not fit in 32 bytes');
  }
  return out;
}
