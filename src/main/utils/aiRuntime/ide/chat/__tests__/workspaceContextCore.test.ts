/**
 * workspaceContextCore 目录引用展开测试：
 * - collectDirPrefixesFromFiles 前缀推导
 * - expandUserTextWithWorkspaceFiles：@文件 注入内容；@目录 注入提示块（不读内容）；
 *   目录命中文件数计数；文件与目录同名前缀时文件优先
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  collectDirPrefixesFromFiles,
  collectAtWorkspacePathsInText,
  expandUserTextWithWorkspaceFiles,
  buildMultiRootWorkspaceSection,
} from '../workspaceContextCore';

describe('collectAtWorkspacePathsInText 前缀 Trie 匹配', () => {
  it('最长已知路径优先（短路径为长路径前缀时不误选短路径）', () => {
    expect(collectAtWorkspacePathsInText('查看 @src/a/b.ts', ['src/a', 'src/a/b.ts'])).toEqual([
      'src/a/b.ts',
    ]);
  });

  it('可命中较短的完整路径（长路径不匹配文本时回落到前缀命中）', () => {
    expect(collectAtWorkspacePathsInText('查看 @src/a', ['src/a', 'src/a/b.ts'])).toEqual([
      'src/a',
    ]);
  });

  it('按出现顺序去重返回', () => {
    expect(collectAtWorkspacePathsInText('先 @b.ts 后 @a.ts 再 @b.ts', ['a.ts', 'b.ts'])).toEqual([
      'b.ts',
      'a.ts',
    ]);
  });

  it('支持全角 ＃ 引用前缀', () => {
    expect(collectAtWorkspacePathsInText('＃src/a.ts', ['src/a.ts'])).toEqual(['src/a.ts']);
  });

  it('无命中返回空数组', () => {
    expect(collectAtWorkspacePathsInText('没有引用', ['src/a.ts'])).toEqual([]);
    expect(collectAtWorkspacePathsInText('@未知/x.ts', ['src/a.ts'])).toEqual([]);
  });

  it('已知路径反斜杠归一化后可被正斜杠文本命中', () => {
    expect(collectAtWorkspacePathsInText('@src/a.ts', ['src\\a.ts'])).toEqual(['src/a.ts']);
  });

  it('无引用标记文本短路返回空数组（不构建匹配索引）', () => {
    // info 普通消息不含 @ 时为高频路径：应直接返回，不遍历/索引大路径清单
    const many = Array.from({ length: 2000 }, (_, i) => `dir/sub/file-${i}.ts`);
    expect(collectAtWorkspacePathsInText('这里没有引用标记，只是一段普通消息', many)).toEqual([]);
  });

  it('路径清单为空时返回空数组', () => {
    expect(collectAtWorkspacePathsInText('@a.ts', [])).toEqual([]);
  });

  it('重复路径不影响最长前缀命中', () => {
    expect(
      collectAtWorkspacePathsInText('看 @src/a/b.ts', ['src/a/b.ts', 'src/a/b.ts', 'src/a']),
    ).toEqual(['src/a/b.ts']);
  });
});

describe('collectDirPrefixesFromFiles', () => {
  it('从文件路径推导全部父目录前缀链', () => {
    expect(collectDirPrefixesFromFiles(['a/b/c.ts', 'a/d.md'])).toEqual(
      expect.arrayContaining(['a', 'a/b']),
    );
    expect(collectDirPrefixesFromFiles(['a/b/c.ts', 'a/d.md'])).toHaveLength(2);
  });

  it('根级文件不产生目录前缀；反斜杠归一化', () => {
    expect(collectDirPrefixesFromFiles(['README.md'])).toEqual([]);
    expect(collectDirPrefixesFromFiles(['a\\b\\c.ts'])).toEqual(['a', 'a/b']);
  });
});

describe('expandUserTextWithWorkspaceFiles 目录引用', () => {
  let root = '';

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-ctx-core-'));
    fs.mkdirSync(path.join(root, 'src', 'nested'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 1;\n');
    fs.writeFileSync(path.join(root, 'src', 'nested', 'b.ts'), 'export const b = 2;\n');
  });

  afterAll(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const known = ['README.md', 'src/a.ts', 'src/nested/b.ts'];

  it('@目录引用 注入提示块（含文件计数），不展开内容', async () => {
    const out = await expandUserTextWithWorkspaceFiles('帮我分析 @src 这个目录', root, known);
    expect(out).toContain('### 工作区目录: src');
    expect(out).toContain('包含 2 个文件');
    expect(out).not.toContain('```');
    expect(out).not.toContain('export const a');
  });

  it('@文件引用 仍注入文件内容块', async () => {
    const out = await expandUserTextWithWorkspaceFiles('看看 @src/a.ts', root, known);
    expect(out).toContain('### 工作区文件: src/a.ts');
    expect(out).toContain('export const a = 1;');
  });

  it('目录与文件前缀并存：@文件精确路径优先命中文件', async () => {
    const out = await expandUserTextWithWorkspaceFiles('看 @src/a.ts 与 @src', root, known);
    expect(out).toContain('### 工作区文件: src/a.ts');
    expect(out).toContain('### 工作区目录: src');
  });

  it('无命中时原文返回', async () => {
    const text = '没有任何引用的消息';
    expect(await expandUserTextWithWorkspaceFiles(text, root, known)).toBe(text);
  });
});

describe('buildMultiRootWorkspaceSection 多根工作区感知段', () => {
  it('无参考项目时返回空串（零注入）', () => {
    expect(buildMultiRootWorkspaceSection('d:/ws/main', [])).toBe('');
    expect(buildMultiRootWorkspaceSection('d:/ws/main', ['  ', ''])).toBe('');
    expect(buildMultiRootWorkspaceSection(undefined, ['d:/ws/ref'])).toBe('');
  });

  it('注入主项目路径、参考项目路径与寻址规则', () => {
    const section = buildMultiRootWorkspaceSection('d:\\ws\\main', ['d:\\ws\\ref-a', 'e:/ws/ref-b']);
    expect(section).toContain('【多根工作区】');
    expect(section).toContain('d:/ws/main');
    expect(section).toContain('d:/ws/ref-a');
    expect(section).toContain('e:/ws/ref-b');
    expect(section).toContain('绝对路径');
    expect(section).toContain('相对路径');
    expect(section).toContain('cd');
  });

  it('主项目根反斜杠归一化为正斜杠且去尾分隔符', () => {
    const section = buildMultiRootWorkspaceSection('d:\\ws\\main\\', ['d:/ws/ref']);
    expect(section).toContain('d:/ws/main\n');
    expect(section).not.toContain('d:/ws/main/');
  });
});
