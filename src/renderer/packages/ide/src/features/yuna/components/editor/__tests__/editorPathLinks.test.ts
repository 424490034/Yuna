import {
  extractPathLinks,
  resolveModuleSpecifier,
  MODULE_RESOLVE_EXTS,
  MODULE_RESOLVE_INDEXES,
} from '../editorPathLinks';

/** 构造测试用行文本 */
const line = (text: string): string => text;

describe('editorPathLinks.extractPathLinks', () => {
  it('import from 相对路径说明符 → 命中引号内 range', () => {
    const text = line(`import { useTabManager } from './hooks/useTabManager';`);
    const links = extractPathLinks(text, 12);
    expect(links.length).toBe(1);
    expect(links[0].target).toBe('./hooks/useTabManager');
    // range 覆盖引号内路径文本（开引号后一列 → 闭引号前一列）
    const quoteStart = text.indexOf("'./hooks/useTabManager'");
    expect(links[0].range.startColumn).toBe(quoteStart + 2);
    expect(links[0].range.endColumn).toBe(quoteStart + "'./hooks/useTabManager'".length);
  });

  it('export from / import type / 动态 import 均命中', () => {
    expect(extractPathLinks(line(`export { X } from '../edge/types';`), 1)[0].target).toBe('../edge/types');
    expect(extractPathLinks(line(`import type { T } from '../types';`), 1)[0].target).toBe('../types');
    expect(extractPathLinks(line(`const m = await import('./mod');`), 1)[0].target).toBe('./mod');
  });

  it('require 相对路径命中', () => {
    expect(extractPathLinks(line(`const a = require('../utils/util');`), 1)[0].target).toBe('../utils/util');
  });

  it('裸引号内工作区相对路径命中（./ 或 ../ 开头）', () => {
    const links = extractPathLinks(line(`const p = '../foo/bar.ts';`), 3);
    expect(links.length).toBe(1);
    expect(links[0].target).toBe('../foo/bar.ts');
  });

  it('非相对路径的裸包名 import 不命中（node_modules 不在链路内）', () => {
    expect(extractPathLinks(line(`import React from 'react';`), 1).length).toBe(0);
    expect(extractPathLinks(line(`import styled from 'styled-components';`), 1).length).toBe(0);
  });

  it('同range不重复：import 行只产出一个链接', () => {
    const links = extractPathLinks(line(`import x from './x'; import y from './y';`), 1);
    expect(links.length).toBe(2);
  });

  it('行内混合：字符串里的相对路径与 import 说明符同时命中', () => {
    const links = extractPathLinks(line(`import a from './a'; // see '../docs/readme.md'`), 1);
    expect(links.map((l) => l.target).sort()).toEqual(['../docs/readme.md', './a'].sort());
  });
});

describe('editorPathLinks.resolveModuleSpecifier', () => {
  /** 内存 exists mock */
  const exists = (abs: string): boolean =>
    [
      'D:/wk/src/features/a.ts',
      'D:/wk/src/features/index.ts',
      'D:/wk/src/features/b.tsx',
      'D:/wk/src/main/utils/edge/settings.ts',
    ].includes(abs.replace(/\\/g, '/'));

  it('相对路径直取文件（带扩展名）', async () => {
    await expect(resolveModuleSpecifier('D:/wk/src/features', './a.ts', exists)).resolves.toBe(
      'D:/wk/src/features/a.ts'
    );
  });

  it('无扩展名按候选扩展名探测', async () => {
    await expect(resolveModuleSpecifier('D:/wk/src/features', './b', exists)).resolves.toBe(
      'D:/wk/src/features/b.tsx'
    );
  });

  it('目录命中目录索引（index.ts）', async () => {
    await expect(resolveModuleSpecifier('D:/wk/src', './features', exists)).resolves.toBe(
      'D:/wk/src/features/index.ts'
    );
  });

  it('../ 向上级解析', async () => {
    await expect(
      resolveModuleSpecifier('D:/wk/src/features', '../main/utils/edge/settings', exists)
    ).resolves.toBe('D:/wk/src/main/utils/edge/settings.ts');
  });

  it('不存在返回 null', async () => {
    await expect(resolveModuleSpecifier('D:/wk/src', './nope', exists)).resolves.toBeNull();
  });
});

describe('editorPathLinks 常量', () => {
  it('候选扩展名与目录索引覆盖常用子集', () => {
    expect(MODULE_RESOLVE_EXTS).toContain('.ts');
    expect(MODULE_RESOLVE_EXTS).toContain('.tsx');
    expect(MODULE_RESOLVE_INDEXES).toContain('/index.ts');
  });
});
