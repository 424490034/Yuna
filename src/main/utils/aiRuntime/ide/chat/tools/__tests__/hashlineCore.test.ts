import { parseHashlineHeader, parseLineRef } from '../hashlineCore';

describe('hashlineCore 段头与行锚约束', () => {
  it('只接受 4 位十六进制内容标签', () => {
    expect(parseHashlineHeader('[src/foo.ts#A1B2]')).toEqual({ path: 'src/foo.ts', tag: 'A1B2' });
    expect(parseHashlineHeader('[src/foo.ts#TAG]')).toBeNull();
    expect(parseHashlineHeader('[src/foo.ts#A1B2C]')).toBeNull();
  });

  it('负数装饰不再被误判为行号 1', () => {
    expect(parseLineRef('>160')).toBe(160);
    expect(parseLineRef('+12')).toBe(12);
    expect(() => parseLineRef('-1')).toThrow();
  });
});
