/**
 * grepTargetListCore 表驱动测试：单 URL、单路径、混合、引号含分号、
 * 空项、Windows 盘符路径与 URL 路径续写边界。
 */

import {
  isGrepInternalUrlTarget,
  splitGrepTargetList,
  type GrepTarget,
} from '../grepTargetListCore';

/** 内部 URL 目标 */
const internal = (value: string): GrepTarget => ({ kind: 'internal-url', value });

/** 本地路径目标 */
const local = (value: string): GrepTarget => ({ kind: 'local-path', value });

describe('isGrepInternalUrlTarget', () => {
  it('识别内部 scheme，排除本地/外部 scheme', () => {
    expect(isGrepInternalUrlTarget('artifact://1')).toBe(true);
    expect(isGrepInternalUrlTarget('local://a.md')).toBe(true);
    expect(isGrepInternalUrlTarget('file:///a.md')).toBe(false);
    expect(isGrepInternalUrlTarget('https://example.com/a')).toBe(false);
    expect(isGrepInternalUrlTarget('notes.txt')).toBe(false);
  });
});

describe('splitGrepTargetList', () => {
  it('单个内部 URL', () => {
    expect(splitGrepTargetList('artifact://1')).toEqual([internal('artifact://1')]);
  });

  it('单个本地路径', () => {
    expect(splitGrepTargetList('notes.txt')).toEqual([local('notes.txt')]);
  });

  it('混合列表：内部 URL 与本地路径分别分类', () => {
    expect(splitGrepTargetList('artifact://1;notes.txt')).toEqual([
      internal('artifact://1'),
      local('notes.txt'),
    ]);
  });

  it('多个内部 URL 全部按 URL 分类', () => {
    expect(splitGrepTargetList('artifact://1;artifact://2')).toEqual([
      internal('artifact://1'),
      internal('artifact://2'),
    ]);
  });

  it('引号内的分号不拆分', () => {
    expect(splitGrepTargetList('artifact://1;"notes;1.txt"')).toEqual([
      internal('artifact://1'),
      local('notes;1.txt'),
    ]);
  });

  it('空项被丢弃', () => {
    expect(splitGrepTargetList('artifact://1;;  ;notes.txt')).toEqual([
      internal('artifact://1'),
      local('notes.txt'),
    ]);
  });

  it('Windows 盘符路径含分号时不误拆', () => {
    expect(splitGrepTargetList('C:\\a;b')).toEqual([local('C:\\a;b')]);
  });

  it('纯本地列表保持整串（交给既有路径管道）', () => {
    expect(splitGrepTargetList('a.txt;b.txt')).toEqual([local('a.txt;b.txt')]);
  });

  it('单个内部 URL 的路径含分号时保持整串', () => {
    expect(splitGrepTargetList('local://report;version:abc')).toEqual([
      internal('local://report;version:abc'),
    ]);
  });

  it('本地目标带行范围选择器仍参与拆分', () => {
    expect(splitGrepTargetList('artifact://1;notes.txt:1-5')).toEqual([
      internal('artifact://1'),
      local('notes.txt:1-5'),
    ]);
  });

  it('空输入返回根目录', () => {
    expect(splitGrepTargetList(undefined)).toEqual([local('.')]);
    expect(splitGrepTargetList('   ')).toEqual([local('.')]);
  });
});
