// 引入文件系统能力
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
// 引入临时目录工具
import { tmpdir } from 'node:os';
// 引入路径处理能力
import path from 'node:path';
// 引入待验证的扫描入口
import { scan } from '../scanPanelImports';

// 临时目录列表，用于测试结束后清理
const tempDirs: string[] = [];

// 创建临时项目目录并预置 package.json 作为仓库根标记
function createProjectDir(): string {
  // 生成唯一临时目录
  const dir = mkdtempSync(path.join(tmpdir(), 'a5-panel-import-'));
  // 记录以便清理
  tempDirs.push(dir);
  // 写入根标记，避免向系统临时目录上层误判
  writeFileSync(path.join(dir, 'package.json'), '{"name":"fixture"}', 'utf8');
  // 返回目录
  return dir;
}

// 写入测试源码文件，自动创建父目录
function writeSource(dir: string, relative: string, content: string): string {
  // 计算完整路径
  const file = path.join(dir, relative);
  // 确保父目录存在
  mkdirSync(path.dirname(file), { recursive: true });
  // 写入源码
  writeFileSync(file, content, 'utf8');
  // 返回完整路径
  return file;
}

// 按扫描结果中的文件路径建立索引
function indexByFile(entries: ReturnType<typeof scan>): Map<string, ReturnType<typeof scan>[number]> {
  // 逐条放入映射
  return new Map(entries.map((entry) => [entry.file, entry]));
}

// 测试结束后清理全部临时目录
afterAll(() => {
  // 逐个删除
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

// 面板 import 闭包扫描测试集
describe('scan', () => {
  // 基础解析与检测项校验
  it('解析相对 import、css 导入、顶层 window 副作用与 context 调用', () => {
    // 创建临时项目
    const dir = createProjectDir();
    // 入口文件导入组件、样式并引用 b
    const entry = writeSource(
      dir,
      'a.tsx',
      ["import { b } from './b';", "import './style.css';", 'export const a = b;'].join('\n'),
    );
    // 依赖文件包含顶层 window 访问与 context 调用
    writeSource(
      dir,
      'b.ts',
      ['window.foo = 1;', 'useThingContext();', 'export const b = 1;'].join('\n'),
    );
    // 样式文件本体
    writeSource(dir, 'style.css', '.a { color: red; }');
    // 执行扫描
    const entries = scan(entry);
    // 建立索引
    const byFile = indexByFile(entries);
    // 入口应解析到 b.ts 与 style.css
    expect(byFile.get('a.tsx')?.imports).toEqual(expect.arrayContaining(['b.ts', 'style.css']));
    // 入口应标记 css-import
    expect(byFile.get('a.tsx')?.sideEffects).toContain('css-import');
    // 依赖文件应标记顶层 window 副作用
    expect(byFile.get('b.ts')?.sideEffects).toContain('top-level-window');
    // 依赖文件应标记顶层执行
    expect(byFile.get('b.ts')?.sideEffects).toContain('top-level-exec');
    // 依赖文件应采集 context 调用名
    expect(byFile.get('b.ts')?.contexts).toContain('useThingContext');
    // 闭包文件总数为 2（css 不递归）
    expect(entries).toHaveLength(2);
  });

  // 循环 import 终止校验
  it('循环 import 不会死循环', () => {
    // 创建临时项目
    const dir = createProjectDir();
    // a 依赖 b
    const entry = writeSource(dir, 'a.ts', ["import { b } from './b';", 'export const a = b;'].join('\n'));
    // b 反向依赖 a
    writeSource(dir, 'b.ts', ["import { a } from './a';", 'export const b = a;'].join('\n'));
    // 执行扫描
    const entries = scan(entry);
    // 两个文件各出现一次
    expect(entries.map((item) => item.file).sort()).toEqual(['a.ts', 'b.ts']);
  });

  // 外部包不递归校验
  it('外部包只记录包名不递归', () => {
    // 创建临时项目
    const dir = createProjectDir();
    // 入口同时导入 react 与本地模块
    const entry = writeSource(
      dir,
      'a.tsx',
      ["import React from 'react';", "import { b } from './b';", 'export const a = [React, b];'].join('\n'),
    );
    // 本地依赖
    writeSource(dir, 'b.ts', 'export const b = 1;');
    // 执行扫描
    const entries = scan(entry);
    // 建立索引
    const byFile = indexByFile(entries);
    // 外部包保留包名
    expect(byFile.get('a.tsx')?.imports).toContain('react');
    // 仅入口与本地依赖，共 2 个文件
    expect(entries).toHaveLength(2);
  });

  // 目录 index 解析校验
  it('解析 ./c 到 c/index.ts', () => {
    // 创建临时项目
    const dir = createProjectDir();
    // 入口导入目录
    const entry = writeSource(dir, 'a.ts', ["import { c } from './c';", 'export const a = c;'].join('\n'));
    // 目录入口文件
    writeSource(dir, 'c/index.ts', 'export const c = 1;');
    // 执行扫描
    const entries = scan(entry);
    // 建立索引
    const byFile = indexByFile(entries);
    // 解析结果指向 c/index.ts
    expect(byFile.get('a.ts')?.imports).toContain('c/index.ts');
    // 目录入口被递归
    expect(byFile.has('c/index.ts')).toBe(true);
  });

  // 文件数量上限校验
  it('maxFiles 为 1 时只返回入口文件', () => {
    // 创建临时项目
    const dir = createProjectDir();
    // 入口依赖 b 与 c
    const entry = writeSource(
      dir,
      'a.ts',
      ["import './b';", "import './c';", 'export const a = 1;'].join('\n'),
    );
    // 依赖 b
    writeSource(dir, 'b.ts', 'export const b = 1;');
    // 依赖 c
    writeSource(dir, 'c.ts', 'export const c = 1;');
    // 执行限制扫描
    const entries = scan(entry, { maxFiles: 1 });
    // 结果长度受上限约束
    expect(entries).toHaveLength(1);
  });

  // 函数体内 DOM 访问不计顶层副作用
  it('函数体内的 document 访问不算顶层副作用', () => {
    // 创建临时项目
    const dir = createProjectDir();
    // 入口在函数体内访问 document
    const entry = writeSource(
      dir,
      'a.ts',
      ["function readTitle() { return document.title; }", 'export const a = readTitle;'].join('\n'),
    );
    // 执行扫描
    const entries = scan(entry);
    // 不应出现顶层 document 副作用
    expect(entries[0]?.sideEffects).not.toContain('top-level-document');
  });
});
