/**
 * workspaceByteReadCore：区间夹取与 UTF-8 字符边界校正纯函数。
 */

import {
  BYTE_RANGE_MAX_LENGTH,
  alignUtf8Prefix,
  alignUtf8Range,
  resolveByteRange,
  utf8SequenceLength,
} from '../workspaceByteReadCore';

describe('resolveByteRange 区间夹取', () => {
  it('offset 越界夹到文件末尾、length 归零', () => {
    expect(resolveByteRange(100, { offset: 200, length: 10 })).toEqual({
      offset: 100,
      length: 0,
      endExclusive: 100,
      capped: false,
      hasMore: false,
    });
  });

  it('length 超硬上限截断并标记 capped/hasMore', () => {
    const capped = resolveByteRange(BYTE_RANGE_MAX_LENGTH + 5, { length: 10 * 1024 * 1024 });
    expect(capped.capped).toBe(true);
    expect(capped.length).toBe(BYTE_RANGE_MAX_LENGTH);
    expect(capped.hasMore).toBe(true);
  });

  it('缺省长度回落缺省值且不超过剩余字节', () => {
    const range = resolveByteRange(10, {});
    expect(range.offset).toBe(0);
    expect(range.length).toBe(10);
    expect(range.hasMore).toBe(false);
  });
});

describe('alignUtf8Prefix UTF-8 边界', () => {
  it('只允许 3 字节时丢弃不完整的 4 字节字符', () => {
    const emoji = Buffer.from('😀B', 'utf8');
    expect(alignUtf8Prefix(emoji, 3)).toEqual({ start: 0, end: 0 });
  });

  it('跳过起始续字节，命中后续字符', () => {
    const tail = Buffer.from([0x9f, 0x98, 0x80, 0x42]);
    expect(alignUtf8Prefix(tail, tail.length)).toEqual({ start: 3, end: 4 });
  });

  it('整段校正裁掉尾部不完整序列', () => {
    const bytes = Buffer.from('中', 'utf8');
    expect(alignUtf8Range(bytes.subarray(0, 2))).toEqual({ start: 0, end: 0 });
    expect(alignUtf8Range(bytes)).toEqual({ start: 0, end: 3 });
  });

  it('UTF-8 首字节序列长度映射', () => {
    expect(utf8SequenceLength(0x41)).toBe(1);
    expect(utf8SequenceLength(0xc3)).toBe(2);
    expect(utf8SequenceLength(0xe4)).toBe(3);
    expect(utf8SequenceLength(0xf0)).toBe(4);
    expect(utf8SequenceLength(0x80)).toBe(0);
  });
});
