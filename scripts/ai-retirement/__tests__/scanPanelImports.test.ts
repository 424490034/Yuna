// 引入文件系统能力
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
// 引入临时目录工具
import { tmpdir } from 'node:os';
// 引入路径处理能力
import path from 'node:path';
// 引入待验证的扫描入口
import { scan } from '../scanPanelImports';
// 引入副作用分类汇总
import { summarizeSideEffects } from '../classify';

// 临时目录列表，用于测试结束后清理
const tempDirs: string[] = [];
// 创建临时项目目录并预置 package.json 作为仓库根标记
function createProjectDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'a5-panel-import-'));
  tempDirs.push(dir);
  writeFileSync(path.join(dir, 'package.json'), '{"name":"fixture"}', 'utf8');
  return dir;
}
// 写入测试源码文件，自动创建父目录
function writeSource(dir: string, relative: string, content: string): string {
  const file = path.join(dir, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content, 'utf8');
  return file;
}
// 按扫描结果中的文件路径建立索引
function indexByFile(entries: ReturnType<typeof scan>): Map<string, ReturnType<typeof scan>[number]> {
  return new Map(entries.map((entry) => [entry.file, entry]));
}
// 测试结束后清理全部临时目录
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

// 面板 import 闭包扫描测试集
describe('scan', () => {
  // 基础解析与检测项校验
  it('解析相对 import、css 导入、顶层 window 副作用与 context 调用', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.tsx', ["import { b } from './b';", "import './style.css';", 'export const a = b;'].join('\n'));
    writeSource(dir, 'b.ts', ["import { useThingContext } from './hooks';", 'window.foo = 1;', 'useThingContext();', 'export const b = 1;'].join('\n'));
    writeSource(dir, 'hooks.ts', 'export const useThingContext = () => 1;');
    writeSource(dir, 'style.css', '.a { color: red; }');
    const entries = scan(entry);
    const byFile = indexByFile(entries);
    expect(byFile.get('a.tsx')?.imports).toEqual(expect.arrayContaining(['b.ts', 'style.css']));
    expect(byFile.get('a.tsx')?.sideEffects).toContain('css-import');
    expect(byFile.get('b.ts')?.sideEffects).toContain('top-level-window');
    expect(byFile.get('b.ts')?.sideEffects).toContain('top-level-exec');
    expect(byFile.get('b.ts')?.contexts).toContain('useThingContext');
    expect(byFile.get('b.ts')?.realSideEffects).toEqual(expect.arrayContaining([{ line: 2, kind: 'window-access' }]));
    expect(entries).toHaveLength(3);
  });

  // 循环 import 终止校验
  it('循环 import 不会死循环', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.ts', ["import { b } from './b';", 'export const a = b;'].join('\n'));
    writeSource(dir, 'b.ts', ["import { a } from './a';", 'export const b = a;'].join('\n'));
    expect(scan(entry).map((item) => item.file).sort()).toEqual(['a.ts', 'b.ts']);
  });

  // 外部包不递归校验
  it('外部包只记录包名不递归', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.tsx', ["import React from 'react';", "import { b } from './b';", 'export const a = [React, b];'].join('\n'));
    writeSource(dir, 'b.ts', 'export const b = 1;');
    const entries = scan(entry);
    const byFile = indexByFile(entries);
    expect(byFile.get('a.tsx')?.imports).toContain('react');
    expect(entries).toHaveLength(2);
  });

  // 目录 index 解析与解析失败不递归
  it('解析 ./c 到 c/index.tsx，解析失败只记录不递归', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.ts', ["import './c';", "import './missing';", 'export const a = 1;'].join('\n'));
    writeSource(dir, 'c/index.tsx', 'export const c = 1;');
    const entries = scan(entry);
    const byFile = indexByFile(entries);
    expect(byFile.get('a.ts')?.imports).toEqual(expect.arrayContaining(['c/index.tsx', 'missing']));
    expect(byFile.has('c/index.tsx')).toBe(true);
    expect(entries).toHaveLength(2);
  });

  // 文件数量上限校验
  it('maxFiles 为 1 时只返回入口文件', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.ts', ["import './b';", "import './c';", 'export const a = 1;'].join('\n'));
    writeSource(dir, 'b.ts', 'export const b = 1;');
    writeSource(dir, 'c.ts', 'export const c = 1;');
    expect(scan(entry, { maxFiles: 1 })).toHaveLength(1);
  });

  // 函数体内 DOM 访问与调用不计模块加载期行为
  it('函数体内的 document 访问与调用不算顶层副作用', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.ts', ["function readTitle() { init(); return document.title; }", 'export const a = readTitle;'].join('\n'));
    const item = scan(entry)[0];
    expect(item?.sideEffects).not.toContain('top-level-document');
    expect(item?.sideEffects).not.toContain('top-level-exec');
    expect(item?.loadTimeCalls).toHaveLength(0);
  });

  // 声明初始化调用进入 loadTimeCalls，但不计入 top-level-exec
  it('声明初始化调用被 loadTimeCalls 记录但不计入 top-level-exec', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.ts', ['const value = factory();', 'export const a = value;'].join('\n'));
    const item = scan(entry)[0];
    expect(item?.loadTimeCalls).toEqual([{ line: 1, callee: 'factory' }]);
    expect(item?.sideEffects).not.toContain('top-level-exec');
    expect(item?.realSideEffects).toHaveLength(0);
  });

  // 动态 import 与 require 递归
  it('动态 import 与 require 参与闭包递归', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.ts', ["const b = import('./b');", "const c = require('./c');", 'export const a = [b, c];'].join('\n'));
    writeSource(dir, 'b.ts', 'export const b = 1;');
    writeSource(dir, 'c.ts', 'export const c = 1;');
    const entries = scan(entry);
    const byFile = indexByFile(entries);
    expect(byFile.get('a.ts')?.imports).toEqual(expect.arrayContaining(['b.ts', 'c.ts']));
    expect(byFile.get('a.ts')?.loadTimeCalls).toHaveLength(0);
    expect(entries).toHaveLength(3);
  });

  // barrel 导入的 useI18n 必须被 context 聚合捕获
  it('捕获 barrel 导入的 useI18n 且不误收普通 hook', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'components/panel/Panel.tsx', ["import { useState } from 'react';", "import { useI18n } from '../../i18n';", 'export function Panel() { useState(0); useI18n(); return null; }'].join('\n'));
    writeSource(dir, 'i18n/index.ts', "export { useI18n } from './I18nContext';");
    writeSource(dir, 'i18n/I18nContext.ts', 'export const useI18n = () => ({ t: (key: string) => key });');
    const item = indexByFile(scan(entry)).get('components/panel/Panel.tsx');
    expect(item?.contexts).toContain('useI18n');
    expect(item?.contexts).not.toContain('useState');
  });

  // 真实副作用筛选与声明初始化隔离
  it('区分真实副作用、嵌套调用与普通声明初始化', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.ts', [
      'const api = axios.create({ baseURL: getBaseURL() });',
      'const endpoint = getBaseURL();',
      "window.addEventListener('ready', () => {});",
      'const globalRef = globalThis as { flag?: number };',
      'globalRef.flag = 1;',
      'export const a = api;',
    ].join('\n'));
    const item = scan(entry)[0];
    const kinds = item?.realSideEffects.map((effect) => effect.kind) ?? [];
    expect(kinds).toEqual(expect.arrayContaining(['axios-create', 'nested-call', 'window-access', 'global-register', 'global-write']));
    expect(item?.realSideEffects.filter((effect) => effect.line === 2)).toHaveLength(0);
    expect(item?.sideEffects).toContain('top-level-window');
    expect(item?.sideEffects).toContain('top-level-exec');
    expect(item?.loadTimeCalls.map((call) => call.callee)).toEqual(expect.arrayContaining(['axios.create', 'getBaseURL', 'window.addEventListener']));
  });

  // 模块顶层 I/O 风险调用不得被静默丢弃
  it('模块顶层 ensure/wait/axiosInstance 调用落入 review 或 io', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.ts', ['ensureBackendReady();', 'ensureAxios();', 'axiosInstance.get();', 'waitBackendReady();', 'export const a = 1;'].join('\n'));
    const summary = summarizeSideEffects(scan(entry));
    expect(summary.io.length + summary.review.length).toBeGreaterThan(0);
    expect(summary.io.map((effect) => effect.kind)).toContain('axios-instance-call');
    expect(summary.review.map((effect) => effect.callee)).toEqual(expect.arrayContaining(['ensureBackendReady', 'ensureAxios', 'waitBackendReady']));
  });

  // defineTheme 参数中的非白名单嵌套调用必须落 review
  it('defineTheme 参数中的未知 I/O 调用不被判为 accepted-global', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.ts', ["const theme = defineTheme('x', doSomethingWithIo());", 'export const a = theme;'].join('\n'));
    const summary = summarizeSideEffects(scan(entry));
    expect(summary.acceptedGlobal.some((effect) => effect.kind === 'nested-call')).toBe(false);
    expect(summary.review.some((effect) => effect.kind === 'nested-call' && effect.callee === 'doSomethingWithIo')).toBe(true);
  });

  // defineTheme 参数中的白名单纯函数不计入独立副作用
  it('defineTheme 参数中的白名单纯函数不重复计数', () => {
    const dir = createProjectDir();
    const entry = writeSource(dir, 'a.ts', ["const theme = defineTheme('x', buildVoidThemeData('dark'));", 'export const a = theme;'].join('\n'));
    const summary = summarizeSideEffects(scan(entry));
    expect(summary.acceptedGlobal.map((effect) => effect.kind)).toEqual(['theme-register']);
    expect(summary.review).toHaveLength(0);
  });
});
