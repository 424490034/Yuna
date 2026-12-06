/**
 * 线性时间正则单测
 *
 * 覆盖常规语义（分组、量词、锚点、标志）与安全边界（恶意回溯、超大输入、
 * 不支持语法显式失败），确保主路径不会退化为原生回溯执行。
 */
import { LinearRegExp, UnsupportedPatternError } from '../index';

describe('LinearRegExp · 基础语义', () => {
  it('字面量命中位置与全局 lastIndex', () => {
    const regex = new LinearRegExp('DANGER', 'g');
    const first = regex.exec('xxDANGERyyDANGER');
    expect(first?.[0]).toBe('DANGER');
    expect(first?.index).toBe(2);
    expect(regex.lastIndex).toBe(8);
    const second = regex.exec('xxDANGERyyDANGER');
    expect(second?.index).toBe(10);
    expect(regex.exec('xxDANGERyyDANGER')).toBeNull();
    expect(regex.lastIndex).toBe(0);
  });

  it('与原生结果一致的分组、择一与贪婪量词', () => {
    const samples = ['abc', 'aaab', 'ac', 'zzz'];
    const patterns = ['a+', '(a|b)+', 'a{2,3}b', 'a.*?c', '^a', 'c$', 'b?'];
    for (const source of patterns) {
      const linear = new LinearRegExp(source);
      const native = new RegExp(source);
      for (const text of samples) {
        const left = linear.exec(text);
        const right = native.exec(text);
        expect(left?.[0] ?? null).toBe(right?.[0] ?? null);
        expect(left?.index ?? -1).toBe(right?.index ?? -1);
      }
    }
  });

  it('捕获组与命名组', () => {
    const regex = new LinearRegExp('(?<year>\\d{4})-(\\d{2})');
    const matched = regex.exec('date 2026-11 end');
    expect(matched?.[0]).toBe('2026-11');
    expect(matched?.[1]).toBe('2026');
    expect(matched?.[2]).toBe('11');
    expect(matched?.groups?.year).toBe('2026');
  });

  it('d 标志返回分组区间', () => {
    const matched = new LinearRegExp('(a)(b)?', 'd').exec('a');
    expect(matched?.indices?.[0]).toEqual([0, 1]);
    expect(matched?.indices?.[1]).toEqual([0, 1]);
    expect(matched?.indices?.[2]).toBeUndefined();
  });

  it('惰性量词优先最短匹配', () => {
    const regex = new LinearRegExp('a.*?c');
    expect(regex.exec('a123c456c')?.[0]).toBe('a123c');
  });

  it('忽略大小写、多行与 dotAll', () => {
    expect(new LinearRegExp('abc', 'i').test('xxABCxx')).toBe(true);
    const multiline = new LinearRegExp('^b$', 'm');
    expect(multiline.exec('a\nb\nc')?.index).toBe(2);
    expect(new LinearRegExp('a.c', 's').test('a\nc')).toBe(true);
    expect(new LinearRegExp('a.c').test('a\nc')).toBe(false);
  });

  it('字符类、转义类与单词边界', () => {
    expect(new LinearRegExp('[A-F0-9]+').exec('zzA9F')?.[0]).toBe('A9F');
    expect(new LinearRegExp('[^0-9]+').exec('12ab34')?.[0]).toBe('ab');
    expect(new LinearRegExp('\\d+').exec('x123y')?.[0]).toBe('123');
    expect(new LinearRegExp('\\w+').exec('--ab_1--')?.[0]).toBe('ab_1');
    expect(new LinearRegExp('\\s+').test('a \t b')).toBe(true);
    expect(new LinearRegExp('\\bcat\\b').test('a cat!')).toBe(true);
    expect(new LinearRegExp('\\bcat\\b').test('scatter')).toBe(false);
    expect(new LinearRegExp('\\Bcat\\B').test('scatter')).toBe(true);
  });

  it('空匹配在全局模式下不自动前移', () => {
    const regex = new LinearRegExp('a*', 'g');
    const matched = regex.exec('bbb');
    expect(matched?.[0]).toBe('');
    expect(regex.lastIndex).toBe(0);
  });
});

describe('LinearRegExp · 与原生语义对齐', () => {
  it('确定性随机样本上的匹配文本与位置一致', () => {
    const patterns = [
      '\\bcat\\b',
      '[a-c]+',
      'a{1,3}',
      '(ab|a)+',
      '.*',
      '\\w+',
      '^[a-z]+$',
      '\\d{2,3}',
      'a.*?b',
      '(?:ab)*',
    ];
    const alphabet = 'abc12 _';
    let seed = 123456789;
    const nextChar = (): string => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return alphabet[seed % alphabet.length] as string;
    };
    for (const source of patterns) {
      const linear = new LinearRegExp(source);
      const native = new RegExp(source);
      for (let round = 0; round < 60; round += 1) {
        let text = '';
        const length = seed % 12;
        for (let index = 0; index < length; index += 1) {
          text += nextChar();
        }
        const left = linear.exec(text);
        const right = native.exec(text);
        expect(`${left?.[0] ?? ''}@${left?.index ?? -1}`).toBe(`${right?.[0] ?? ''}@${right?.index ?? -1}`);
      }
    }
  });
});

describe('LinearRegExp · 安全边界', () => {
  it('恶意嵌套量词在线性时间内返回无匹配', () => {
    const regex = new LinearRegExp('(a+)+$');
    const text = `${'a'.repeat(50_000)}!`;
    const started = Date.now();
    expect(regex.test(text)).toBe(false);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('歧义择一模式在线性时间内返回', () => {
    const regex = new LinearRegExp('(a|aa)+b');
    const text = 'a'.repeat(40_000);
    const started = Date.now();
    expect(regex.test(text)).toBe(false);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('超大输入末尾命中仍保持线性', () => {
    const regex = new LinearRegExp('NEEDLE', 'g');
    const text = `${'x'.repeat(2_000_000)}NEEDLE`;
    const started = Date.now();
    const matched = regex.exec(text);
    expect(matched?.index).toBe(2_000_000);
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('环视回退原生匹配，其余不可线性化语法仍拒绝', () => {
    // info 环视语法无法线性化：回退原生匹配（输入上限内）
    expect(new LinearRegExp('a(?=b)').test('ab')).toBe(true);
    expect(new LinearRegExp('a(?=b)').test('ac')).toBe(false);
    expect(new LinearRegExp('(?<=a)b').test('ab')).toBe(true);
    expect(new LinearRegExp('foo(?!bar)').test('foo baz')).toBe(true);
    expect(new LinearRegExp('foo(?!bar)').test('foobar')).toBe(false);
    // info 反向引用、Unicode 属性仍显式拒绝
    expect(() => new LinearRegExp('(a)\\1')).toThrow(UnsupportedPatternError);
    expect(() => new LinearRegExp('\\p{Letter}')).toThrow(UnsupportedPatternError);
  });

  it('非法语法保持原生 SyntaxError', () => {
    expect(() => new LinearRegExp('(')).toThrow(SyntaxError);
    expect(() => new LinearRegExp('X', 'zz')).toThrow(SyntaxError);
  });

  it('超大重复次数显式拒绝', () => {
    expect(() => new LinearRegExp('a{1,100000}')).toThrow(UnsupportedPatternError);
  });
});
