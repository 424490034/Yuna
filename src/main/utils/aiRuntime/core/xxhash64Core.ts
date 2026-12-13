/**
 * xxhash64Core — 纯 TypeScript 的 XXH64 摘要（无原生依赖，无 IO）
 *
 * 供 Claude Code 计费证明 cch 计算使用：对未压缩请求体取 XXH64 后取低 20 位。
 * 按 XXH64 规范实现：小端读取、64 位掩码回绕、种子按无符号 64 位解释。
 */

/** 64 位无符号掩码 */
const MASK64 = 0xffffffffffffffffn;

/** XXH64 质数 1 */
const PRIME64_1 = 0x9e3779b185ebca87n;

/** XXH64 质数 2 */
const PRIME64_2 = 0xc2b2ae3d27d4eb4fn;

/** XXH64 质数 3 */
const PRIME64_3 = 0x165667b19e3779f9n;

/** XXH64 质数 4 */
const PRIME64_4 = 0x85ebca77c2b2ae63n;

/** XXH64 质数 5 */
const PRIME64_5 = 0x27d4eb2f165667c5n;

/** 把种子归一为无符号 64 位（支持有符号 bigint 与普通数字） */
function normalizeSeed(seed: bigint | number): bigint {
  const value = typeof seed === 'bigint' ? seed : BigInt(Math.trunc(seed));
  return BigInt.asUintN(64, value);
}

/** 64 位循环左移 */
function rotateLeft64(value: bigint, bits: number): bigint {
  const shift = BigInt(bits);
  return ((value << shift) | (value >> (64n - shift))) & MASK64;
}

/** 小端读取 64 位无符号整数 */
function readUint64LE(bytes: Uint8Array, offset: number): bigint {
  let value = 0n;
  for (let index = 0; index < 8; index += 1) {
    value |= BigInt(bytes[offset + index]) << BigInt(index * 8);
  }
  return value;
}

/** 小端读取 32 位无符号整数 */
function readUint32LE(bytes: Uint8Array, offset: number): bigint {
  let value = 0n;
  for (let index = 0; index < 4; index += 1) {
    value |= BigInt(bytes[offset + index]) << BigInt(index * 8);
  }
  return value;
}

/** 单轮混入 */
function round64(accumulator: bigint, input: bigint): bigint {
  const product = (accumulator + input * PRIME64_2) & MASK64;
  return (rotateLeft64(product, 31) * PRIME64_1) & MASK64;
}

/** 主循环后合并单条累加器 */
function mergeRound64(accumulator: bigint, value: bigint): bigint {
  const mixed = round64(0n, value);
  return (((accumulator ^ mixed) * PRIME64_1) + PRIME64_4) & MASK64;
}

/**
 * 计算 XXH64 摘要。
 *
 * @param input 输入字节或字符串（字符串按 UTF-8 编码）
 * @param seed 种子（64 位有符号或无符号，缺省 0）
 * @returns 无符号 64 位摘要
 */
export function xxHash64(input: Uint8Array | string, seed: bigint | number = 0n): bigint {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const length = bytes.length;
  const seedValue = normalizeSeed(seed);
  let offset = 0;
  let hash: bigint;

  if (length >= 32) {
    let lane1 = (seedValue + PRIME64_1 + PRIME64_2) & MASK64;
    let lane2 = (seedValue + PRIME64_2) & MASK64;
    let lane3 = seedValue;
    let lane4 = (seedValue - PRIME64_1) & MASK64;
    const limit = length - 32;
    while (offset <= limit) {
      lane1 = round64(lane1, readUint64LE(bytes, offset));
      offset += 8;
      lane2 = round64(lane2, readUint64LE(bytes, offset));
      offset += 8;
      lane3 = round64(lane3, readUint64LE(bytes, offset));
      offset += 8;
      lane4 = round64(lane4, readUint64LE(bytes, offset));
      offset += 8;
    }
    hash = (rotateLeft64(lane1, 1) + rotateLeft64(lane2, 7) + rotateLeft64(lane3, 12) + rotateLeft64(lane4, 18)) & MASK64;
    hash = mergeRound64(hash, lane1);
    hash = mergeRound64(hash, lane2);
    hash = mergeRound64(hash, lane3);
    hash = mergeRound64(hash, lane4);
  } else {
    hash = (seedValue + PRIME64_5) & MASK64;
  }

  hash = (hash + BigInt(length)) & MASK64;

  while (offset + 8 <= length) {
    hash ^= round64(0n, readUint64LE(bytes, offset));
    hash = (rotateLeft64(hash, 27) * PRIME64_1 + PRIME64_4) & MASK64;
    offset += 8;
  }
  if (offset + 4 <= length) {
    hash ^= (readUint32LE(bytes, offset) * PRIME64_1) & MASK64;
    hash = (rotateLeft64(hash, 23) * PRIME64_2 + PRIME64_3) & MASK64;
    offset += 4;
  }
  while (offset < length) {
    hash ^= (BigInt(bytes[offset]) * PRIME64_5) & MASK64;
    hash = (rotateLeft64(hash, 11) * PRIME64_1) & MASK64;
    offset += 1;
  }

  hash ^= hash >> 33n;
  hash = (hash * PRIME64_2) & MASK64;
  hash ^= hash >> 29n;
  hash = (hash * PRIME64_3) & MASK64;
  hash ^= hash >> 32n;
  return hash & MASK64;
}
