/**
 * codeFenceCore 单元测试：未闭合代码围栏补闭合纯函数。
 * 覆盖无围栏、已闭合、单未闭合、反引号/波浪号混用、长度不一致、info string 与末尾空行。
 */

import { closeUnclosedCodeFence } from '../codeFenceCore';

describe('closeUnclosedCodeFence 未闭合围栏补闭合', () => {
  it('无围栏文本原样返回', () => {
    const text = '普通说明\n第二行';
    expect(closeUnclosedCodeFence(text)).toBe(text);
  });

  it('已闭合的反引号围栏不处理', () => {
    const text = '```ts\nconst a = 1;\n```';
    expect(closeUnclosedCodeFence(text)).toBe(text);
  });

  it('已闭合的波浪号围栏不处理', () => {
    const text = '~~~\ncode\n~~~';
    expect(closeUnclosedCodeFence(text)).toBe(text);
  });

  it('单个未闭合反引号围栏在末尾补闭合', () => {
    expect(closeUnclosedCodeFence('```\ncode')).toBe('```\ncode\n```');
  });

  it('单个未闭合波浪号围栏在末尾补闭合', () => {
    expect(closeUnclosedCodeFence('~~~\ncode')).toBe('~~~\ncode\n~~~');
  });

  it('反引号围栏中出现的波浪号行不视为闭合', () => {
    expect(closeUnclosedCodeFence('```\ncode\n~~~')).toBe('```\ncode\n~~~\n```');
  });

  it('波浪号围栏中出现的反引号行不视为闭合', () => {
    expect(closeUnclosedCodeFence('~~~\ncode\n```')).toBe('~~~\ncode\n```\n~~~');
  });

  it('闭合围栏长度短于开启围栏时不算闭合', () => {
    expect(closeUnclosedCodeFence('````\ncode\n```')).toBe('````\ncode\n```\n````');
  });

  it('闭合围栏长度不小于开启围栏时正常闭合', () => {
    expect(closeUnclosedCodeFence('```\ncode\n````')).toBe('```\ncode\n````');
    expect(closeUnclosedCodeFence('````\ncode\n`````')).toBe('````\ncode\n`````');
  });

  it('带 info string 的开启围栏仍可补闭合', () => {
    expect(closeUnclosedCodeFence('```ts\nconst a = 1;')).toBe(
      '```ts\nconst a = 1;\n```',
    );
  });

  it('带 info string 的围栏行不能作为闭合行', () => {
    expect(closeUnclosedCodeFence('```\ncode\n```ts')).toBe('```\ncode\n```ts\n```');
  });

  it('结尾已有换行时直接追加闭合围栏', () => {
    expect(closeUnclosedCodeFence('```\ncode\n')).toBe('```\ncode\n```');
  });

  it('结尾存在空行时保留空行并追加闭合围栏', () => {
    expect(closeUnclosedCodeFence('```\ncode\n\n')).toBe('```\ncode\n\n```');
  });

  it('多重未闭合时按最后一个未闭合围栏补闭合', () => {
    expect(closeUnclosedCodeFence('```\na\n```\nb\n~~~\nc')).toBe(
      '```\na\n```\nb\n~~~\nc\n~~~',
    );
  });
});
