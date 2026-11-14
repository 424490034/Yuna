/** @jest-environment node */
import { encodeBencode } from '../bencode';

describe('encodeBencode', () => {
  // 字符串与整数按 bencode 规则编码
  it('编码字符串、整数与列表', () => {
    expect(encodeBencode('spam').toString('utf8')).toBe('4:spam');
    expect(encodeBencode(42).toString('utf8')).toBe('i42e');
    expect(encodeBencode(['a', 1]).toString('utf8')).toBe('l1:ai1ee');
  });

  // 字典键按 UTF-8 字节序排序并忽略 undefined
  it('排序字典键并忽略空值', () => {
    expect(
      encodeBencode({ foo: 'bar', bar: 'baz', empty: undefined }).toString(
        'utf8',
      ),
    ).toBe('d3:bar3:baz3:foo3:bare');
  });

  // 二进制数据按字节长度编码
  it('编码二进制数据', () => {
    const value = Buffer.from([0, 1, 2, 255]);
    expect(encodeBencode(value).toString('hex')).toBe('343a000102ff');
  });

  // 非安全整数应被拒绝
  it('拒绝非安全整数', () => {
    expect(() => encodeBencode(Number.MAX_SAFE_INTEGER + 1)).toThrow(
      'bencode 整数必须是安全整数',
    );
  });
});
