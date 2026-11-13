import { parseConfigNumber } from '../utils';

describe('parseConfigNumber', () => {
  it('解析 aria2 容量单位', () => {
    expect(parseConfigNumber('64M')).toBe(64 * 1024 ** 2);
    expect(parseConfigNumber('1K')).toBe(1024);
    expect(parseConfigNumber('2G')).toBe(2 * 1024 ** 3);
  });

  it('解析普通数字与零', () => {
    expect(parseConfigNumber('0')).toBe(0);
    expect(parseConfigNumber(10)).toBe(10);
    expect(parseConfigNumber(' 128 ')).toBe(128);
  });

  it('无法解析时返回空字符串', () => {
    expect(parseConfigNumber('')).toBe('');
    expect(parseConfigNumber('abc')).toBe('');
    expect(parseConfigNumber(undefined)).toBe('');
  });
});
