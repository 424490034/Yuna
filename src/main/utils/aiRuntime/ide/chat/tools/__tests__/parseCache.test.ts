/**
 * parseCache 内容寻址缓存测试：
 * - 不同口径码（同语言分区键）各自解析，产物不串味（防调用方实参顺序倒置回归）
 * - 同口径码同分区键命中缓存，解析器仅调用一次
 * - lang 参与分区：同口径码按不同语言解析得到不同产物
 */

import { parseCached, clearParseCache } from '../parseCache';

describe('parseCached 内容寻址', () => {
  beforeEach(() => {
    clearParseCache();
  });

  it('不同源码共用同 lang 分区键时各自解析并返回各自产物（不串味）', () => {
    const a = parseCached('const a = 1;', 'ts#2#4', (source) => source.length);
    const b = parseCached('const bbbb = 22;', 'ts#2#4', (source) => source.length);
    expect(a).toBe('const a = 1;'.length);
    expect(b).toBe('const bbbb = 22;'.length);
    expect(a).not.toBe(b);
  });

  it('同源码同 lang 命中缓存（解析器只调用一次）', () => {
    let count = 0;
    const parse = (source: string): number => {
      count += 1;
      return source.length;
    };
    parseCached('same source;', 'ts#2#4', parse);
    parseCached('same source;', 'ts#2#4', parse);
    expect(count).toBe(1);
  });

  it('lang 参与分区：同源码不同语言得到各自产物', () => {
    const asTs = parseCached('x;', 'ts#2#4', () => 'ts-result');
    const asJson = parseCached('x;', 'json#2#4', () => 'json-result');
    expect(asTs).toBe('ts-result');
    expect(asJson).toBe('json-result');
  });
});
