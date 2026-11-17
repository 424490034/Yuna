/**
 * grepBinaryCore 单测：二进制采样判定与提示文案
 * @jest-environment node
 */

import { formatBinaryMatchNote, isBinarySample } from '../grepBinaryCore';

describe('isBinarySample', () => {
  it('前 8KB 出现 NUL 判定为二进制', () => {
    expect(isBinarySample(Uint8Array.from([0x61, 0x00, 0x62]))).toBe(true);
  });

  it('纯文本不判定为二进制', () => {
    expect(isBinarySample(Uint8Array.from([0x61, 0x62, 0x63]))).toBe(false);
  });

  it('NUL 出现在采样窗口之外不判定（避免大文本尾部污染）', () => {
    const bytes = new Uint8Array(9 * 1024);
    bytes.fill(0x61);
    bytes[8 * 1024 + 1] = 0;
    expect(isBinarySample(bytes)).toBe(false);
  });
});

describe('formatBinaryMatchNote', () => {
  it('无命中返回空串', () => {
    expect(formatBinaryMatchNote([])).toBe('');
  });

  it('最多列出 5 条相对路径', () => {
    const note = formatBinaryMatchNote(['a.bin', 'b.bin', 'c.bin', 'd.bin', 'e.bin', 'f.bin', 'g.bin']);
    expect(note).toContain('a.bin, b.bin, c.bin, d.bin, e.bin');
    expect(note).toContain('and 2 more files');
    expect(note).toContain('name one as `path`');
  });
});
