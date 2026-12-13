/**
 * xxhash64Core 测试：覆盖标准 XXH64 已知向量（逐条校验摘要一致）
 *
 * @jest-environment node
 */

import { xxHash64 } from '../xxhash64Core';

/** 标准 XXH64 自检数据填充（PRIME32 起始、填充质数 0x9E3779B185EBCA8D 递推，取每代高字节） */
function fillTestBuffer(length: number): Uint8Array {
  const buffer = new Uint8Array(length);
  let generator = 2654435761n;
  for (let index = 0; index < length; index += 1) {
    buffer[index] = Number((generator >> 56n) & 0xffn);
    generator = (generator * 0x9e3779b185ebca8dn) & 0xffffffffffffffffn;
  }
  return buffer;
}

/** 标准自检向量（长度、种子、期望摘要） */
const SANITY_VECTORS: ReadonlyArray<readonly [number, bigint, string]> = [
  [0, 0n, 'ef46db3751d8e999'],
  [0, 0x9e3779b1n, 'ac75fda2929b17ef'],
  [1, 0n, 'e934a84adb052768'],
  [1, 0x9e3779b1n, '5014607643a9b4c3'],
  [4, 0n, '9136a0dca57457ee'],
  [14, 0n, '8282dcc4994e35c8'],
  [14, 0x9e3779b1n, 'c3bd6bf63deb6df0'],
  [222, 0n, 'b641ae8cb691c174'],
  [222, 0x9e3779b1n, '20cb8ab7ae10c14a'],
];

describe('xxHash64 标准向量', () => {
  const buffer = fillTestBuffer(2367);

  it.each(SANITY_VECTORS)('长度 %i、种子 %s 命中期望摘要', (length, seed, expected) => {
    const digest = xxHash64(buffer.subarray(0, length), seed).toString(16).padStart(16, '0');
    expect(digest).toBe(expected);
  });

  it('空串与 abc 命中期望摘要', () => {
    expect(xxHash64('').toString(16).padStart(16, '0')).toBe('ef46db3751d8e999');
    expect(xxHash64('abc').toString(16).padStart(16, '0')).toBe('44bc2cf5ad770999');
  });

  it('生产种子对 abc 命中期望摘要', () => {
    const digest = xxHash64('abc', 0x4d659218e32a3268n).toString(16).padStart(16, '0');
    expect(digest).toBe('dfc4f4d6913699b6');
  });
});

describe('xxHash64 种子语义', () => {
  it('有符号 -1 等价于无符号 64 位最大值', () => {
    const signed = xxHash64('abc', -1n).toString(16).padStart(16, '0');
    const unsigned = xxHash64('abc', 0xffffffffffffffffn).toString(16).padStart(16, '0');
    expect(signed).toBe('28306e589cc02176');
    expect(signed).toBe(unsigned);
  });

  it('数字种子与 bigint 种子等价', () => {
    const asNumber = xxHash64('abc', 2654435761).toString(16).padStart(16, '0');
    const asBigInt = xxHash64('abc', 2654435761n).toString(16).padStart(16, '0');
    expect(asNumber).toBe('1318df30094a85fd');
    expect(asNumber).toBe(asBigInt);
  });
});
