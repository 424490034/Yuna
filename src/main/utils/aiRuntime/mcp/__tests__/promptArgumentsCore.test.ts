/**
 * @jest-environment node
 */
// info MCP 提示模板参数映射单元测试
// info 覆盖:key=value 具名 / 位置 token 按声明顺序填充 / 已占用名跳过 / 多余 token 忽略 / 原型键安全

import {
  mapPromptArguments,
  resolvePromptArguments,
  type PromptArgumentDecl,
} from '../promptArgumentsCore';

// info 提示模板声明参数
const DECLARED: PromptArgumentDecl[] = [
  { name: 'path', required: true },
  { name: 'mode' },
  { name: 'note' },
];

describe('mapPromptArguments', () => {
  // info key=value token 落入自身名称
  it('key=value token 按具名参数落位', () => {
    expect(mapPromptArguments(DECLARED, ['path=src/app.ts', 'mode=review'])).toEqual({
      path: 'src/app.ts',
      mode: 'review',
    });
  });

  // info 具名 token 保持键入顺序，不做排序或重排
  it('key=value token 保持键入顺序', () => {
    const result = mapPromptArguments(DECLARED, ['note=n', 'path=p', 'mode=m']);
    expect(Object.keys(result)).toEqual(['note', 'path', 'mode']);
  });

  // info 位置 token 按声明顺序填充
  it('位置 token 按声明顺序填充参数', () => {
    expect(mapPromptArguments(DECLARED, ['src/app.ts', 'strict'])).toEqual({
      path: 'src/app.ts',
      mode: 'strict',
    });
  });

  // info 位置 token 跳过已被 key=value 占用的名称
  it('位置 token 跳过已占用的声明名', () => {
    expect(mapPromptArguments(DECLARED, ['mode=review', 'src/app.ts', '补一句'])).toEqual({
      path: 'src/app.ts',
      mode: 'review',
      note: '补一句',
    });
  });

  // info 超过声明数量的位置 token 被丢弃
  it('多余位置 token 忽略', () => {
    expect(mapPromptArguments(DECLARED, ['a', 'b', 'c', 'd'])).toEqual({
      path: 'a',
      mode: 'b',
      note: 'c',
    });
  });

  // info 未声明参数时仅保留具名 token
  it('未声明参数时位置 token 全部忽略', () => {
    expect(mapPromptArguments(undefined, ['a', 'b', 'x=1'])).toEqual({ x: '1' });
  });

  // info 空 token 与空等号前缀按位置处理
  it('空 token 忽略，等号在首位的 token 视为位置参数', () => {
    expect(mapPromptArguments(DECLARED, ['', '=raw', 'tail'])).toEqual({
      path: '=raw',
      mode: 'tail',
    });
  });

  // info 原型名称作为普通键写入，不污染原型链
  it('原型键名安全写入且不污染原型链', () => {
    const result = mapPromptArguments(
      [{ name: '__proto__' }, { name: 'toString' }],
      ['a', 'b'],
    );
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
    expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result, 'toString')).toBe(true);
    expect(result.toString).toBe('b');
  });
});

describe('resolvePromptArguments', () => {
  // info 显式参数优先于同名 token
  it('显式参数优先，位置 token 补充未占用名', () => {
    expect(
      resolvePromptArguments(DECLARED, { path: 'explicit.ts' }, ['positional.ts', 'tail']),
    ).toEqual({ path: 'explicit.ts', mode: 'positional.ts', note: 'tail' });
  });

  // info 无显式参数与 token 时返回空对象
  it('无参数输入返回空对象', () => {
    expect(resolvePromptArguments(DECLARED, undefined, undefined)).toEqual({});
  });

  // info 具名 token 不覆盖显式参数
  it('具名 token 不覆盖显式参数', () => {
    expect(resolvePromptArguments(DECLARED, { mode: 'explicit' }, ['mode=token'])).toEqual({
      mode: 'explicit',
    });
  });
});
