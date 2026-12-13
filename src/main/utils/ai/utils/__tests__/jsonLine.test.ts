// info JSONL 行分隔符转义测试：三条分隔符不得切断一帧，且转义后可无损反序列化

import { escapeJsonLineBreakers, stringifyJsonLine } from '../jsonLineCore';

// info Python str.splitlines 的行边界语义（含 NEL/LS/PS）
const SPLITLINES = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;

describe('stringifyJsonLine', () => {
  it('U+0085/U+2028/U+2029 转义后仍是单行并可 round-trip', () => {
    const text = 'N:"\u0085" L:\u2028 P:\u2029 slash:\\\u0085';
    const event = {
      type: 'tool_execution_end',
      result: { content: [{ type: 'text', text }] },
      [`k\u2028`]: 'v',
    };
    const line = stringifyJsonLine(event);

    expect(`${line}\n`.split(SPLITLINES)).toEqual([line, '']);
    expect(JSON.parse(line)).toEqual(event);
  });

  it('不含分隔符时与 JSON.stringify 结果一致', () => {
    const value = { a: 1, b: '普通文本' };
    expect(stringifyJsonLine(value)).toBe(JSON.stringify(value));
  });

  it('无法序列化的值抛错（不返回 undefined）', () => {
    expect(() => stringifyJsonLine(undefined)).toThrow(TypeError);
  });
});

describe('escapeJsonLineBreakers', () => {
  it('只改写三条分隔符，其余文本原样保留', () => {
    expect(escapeJsonLineBreakers('a\u0085b\u2028c\u2029d')).toBe(
      'a\\u0085b\\u2028c\\u2029d',
    );
    expect(escapeJsonLineBreakers('plain\\u2028text')).toBe('plain\\u2028text');
  });
});
