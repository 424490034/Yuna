/** @jest-environment node */
import { createHash } from 'node:crypto';
import { PieceHasher, suggestPieceLength } from '../pieces';
import { isValidPieceLength } from '../types';

describe('PieceHasher', () => {
  // 跨数据块保持同一分片
  it('跨数据块计算 SHA-1 分片', () => {
    const hasher = new PieceHasher(4, 2);
    hasher.update(Buffer.from('ab'));
    hasher.update(Buffer.from('cdef'));
    hasher.update(Buffer.from('gh'));
    const pieces = hasher.finish();
    expect(hasher.count).toBe(2);
    expect(pieces.subarray(0, 20)).toEqual(
      createHash('sha1').update('abcd').digest(),
    );
    expect(pieces.subarray(20, 40)).toEqual(
      createHash('sha1').update('efgh').digest(),
    );
  });

  // 尾部不足一个分片仍需计算
  it('计算最后一个不完整分片', () => {
    const hasher = new PieceHasher(4, 2);
    hasher.update(Buffer.from('abcde'));
    const pieces = hasher.finish();
    expect(hasher.count).toBe(2);
    expect(pieces.subarray(20, 40)).toEqual(
      createHash('sha1').update('e').digest(),
    );
  });
});

describe('分片大小规则', () => {
  // 按总大小选择推荐分片
  it('根据总大小推荐分片', () => {
    expect(suggestPieceLength(1024)).toBe(32 * 1024);
    expect(suggestPieceLength(128 * 1024 ** 2)).toBe(128 * 1024);
    expect(suggestPieceLength(1024 ** 3)).toBe(512 * 1024);
    expect(suggestPieceLength(4 * 1024 ** 3)).toBe(2 * 1024 ** 2);
    expect(suggestPieceLength(16 * 1024 ** 3)).toBe(8 * 1024 ** 2);
  });

  // 分片大小必须为合法 2 的幂
  it('校验分片大小', () => {
    expect(isValidPieceLength(16 * 1024)).toBe(true);
    expect(isValidPieceLength(16 * 1024 + 1)).toBe(false);
    expect(isValidPieceLength(8 * 1024)).toBe(false);
  });
});
