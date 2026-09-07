import {
  DIR_LIST_MAX_ENTRIES,
  EDITOR_READ_MAX_BYTES,
  isLikelyBinaryBuffer,
  truncateWithTotal,
} from '../../../../utils/nodeServer/server/ideAsync/workspaceGuardCore';

describe('workspaceGuardCore 文件树/编辑器防护纯函数', () => {
  it('EDITOR_READ_MAX_BYTES 为 2MB', () => {
    expect(EDITOR_READ_MAX_BYTES).toBe(2 * 1024 * 1024);
  });

  it('DIR_LIST_MAX_ENTRIES 为 500', () => {
    expect(DIR_LIST_MAX_ENTRIES).toBe(500);
  });

  it('isLikelyBinaryBuffer 头部含 NUL 字节判定为二进制', () => {
    expect(isLikelyBinaryBuffer(Buffer.from('hello world'))).toBe(false);
    const withNul = Buffer.concat([Buffer.from('ok'), Buffer.from([0]), Buffer.from('x')]);
    expect(isLikelyBinaryBuffer(withNul)).toBe(true);
  });

  it('isLikelyBinaryBuffer 仅检测头部 8KB，NUL 在窗口外不误判', () => {
    const head = Buffer.alloc(8192, 0x61);
    const buf = Buffer.concat([head, Buffer.from([0])]);
    expect(isLikelyBinaryBuffer(buf)).toBe(false);
  });

  it('isLikelyBinaryBuffer 恰好在窗口末字节的 NUL 仍判定为二进制', () => {
    const buf = Buffer.concat([Buffer.alloc(8191, 0x61), Buffer.from([0])]);
    expect(isLikelyBinaryBuffer(buf)).toBe(true);
  });

  it('truncateWithTotal 超限截断并报告总数', () => {
    const items = Array.from({ length: DIR_LIST_MAX_ENTRIES + 1 }, (_, i) => i);
    const r = truncateWithTotal(items, DIR_LIST_MAX_ENTRIES);
    expect(r.truncated).toBe(true);
    expect(r.total).toBe(DIR_LIST_MAX_ENTRIES + 1);
    expect(r.items.length).toBe(DIR_LIST_MAX_ENTRIES);
    expect(r.items[0]).toBe(0);
  });

  it('truncateWithTotal 恰好等于上限不截断', () => {
    const items = Array.from({ length: DIR_LIST_MAX_ENTRIES }, (_, i) => i);
    const r = truncateWithTotal(items, DIR_LIST_MAX_ENTRIES);
    expect(r.truncated).toBe(false);
    expect(r.total).toBe(DIR_LIST_MAX_ENTRIES);
    expect(r.items.length).toBe(DIR_LIST_MAX_ENTRIES);
  });

  it('truncateWithTotal 未超限原样返回且不截断', () => {
    const r = truncateWithTotal([1, 2, 3], DIR_LIST_MAX_ENTRIES);
    expect(r.truncated).toBe(false);
    expect(r.total).toBe(3);
    expect(r.items).toEqual([1, 2, 3]);
  });

  it('truncateWithTotal 空列表边界', () => {
    const r = truncateWithTotal([], DIR_LIST_MAX_ENTRIES);
    expect(r.truncated).toBe(false);
    expect(r.total).toBe(0);
    expect(r.items).toEqual([]);
  });
});
