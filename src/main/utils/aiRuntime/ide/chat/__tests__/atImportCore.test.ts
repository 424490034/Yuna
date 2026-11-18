/**
 * atImportCore 测试：
 * - 语法解析：行首/空白后 @ 引用命中（带引号/裸路径）；邮箱/@@/行内代码/fence 内不命中
 * - 展开执行：相对路径以导入文件目录解析、嵌套递归、缺失占位、环路截断告警、
 *   深度上限、单文件超限截断、~ 主目录解析、无引用原样返回、缺省读取器走真实文件系统
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { collectAtImportRefs } from '../atImportCore';
import {
  AT_IMPORT_FILE_MAX_CHARS,
  AT_IMPORT_MAX_DEPTH,
  AT_IMPORT_MAX_EXPANSIONS,
  defaultAtImportReader,
  expandAtImports,
} from '../atImportExpandCore';

/** 内存文件读取注入（键为正斜杠绝对路径），并记录全部被读取的路径 */
function recordingReader(files: Record<string, string>): {
  read: (absPath: string) => string | null;
  reads: string[];
} {
  const reads: string[] = [];
  return {
    reads,
    read: (absPath: string): string | null => {
      const key = absPath.replace(/\\/g, '/');
      reads.push(key);
      const hit = files[key];
      return hit === undefined ? null : hit;
    },
  };
}

/** collectAtImportRefs：语法解析 */
describe('collectAtImportRefs 语法解析', () => {
  it('行首与空白后的裸路径命中', () => {
    expect(collectAtImportRefs('@docs/a.md')).toEqual(['docs/a.md']);
    expect(collectAtImportRefs('见 @docs/a.md 先后 @b.md')).toEqual(['docs/a.md', 'b.md']);
  });

  it('带引号路径（含空格）命中', () => {
    expect(collectAtImportRefs('@"a b.md"')).toEqual(['a b.md']);
    expect(collectAtImportRefs("@'设计 规范.md'")).toEqual(['设计 规范.md']);
  });

  it('邮箱等非边界 @ 不命中', () => {
    expect(collectAtImportRefs('contact user@host.com')).toEqual([]);
    expect(collectAtImportRefs('git@github.com:yuna/yuna.git')).toEqual([]);
  });

  it('@@ 连写不成引用', () => {
    expect(collectAtImportRefs('@@docs/a.md')).toEqual([]);
  });

  it('行内代码内不命中', () => {
    expect(collectAtImportRefs('run `@docs/a.md` now')).toEqual([]);
  });

  it('fence 代码块内不命中', () => {
    expect(collectAtImportRefs('```\n@docs/a.md\n```')).toEqual([]);
    expect(collectAtImportRefs('~~~\n@docs/a.md\n~~~')).toEqual([]);
  });

  it('裸路径尾部标点不参与路径', () => {
    expect(collectAtImportRefs('See @docs/a.md.')).toEqual(['docs/a.md']);
    expect(collectAtImportRefs('(see @docs/a.md)')).toEqual(['docs/a.md']);
  });

  it('\\ 转义空格属裸路径内部', () => {
    expect(collectAtImportRefs('@docs/my\\ file.md')).toEqual(['docs/my file.md']);
  });

  it('按出现顺序去重', () => {
    expect(collectAtImportRefs('@b.md @a.md @b.md')).toEqual(['b.md', 'a.md']);
  });

  it('无引用返回空数组', () => {
    expect(collectAtImportRefs('普通文本，无引用')).toEqual([]);
  });
});

/** expandAtImports：展开执行 */
describe('expandAtImports 展开执行', () => {
  it('相对路径以导入文件所在目录为解析起点', () => {
    const { read, reads } = recordingReader({ 'D:/w/docs/b.md': 'B-CONTENT' });
    const result = expandAtImports('前文\n@b.md\n后文', 'D:/w/docs', read);
    expect(result.content).toBe('前文\nB-CONTENT\n后文');
    expect(reads).toEqual(['D:/w/docs/b.md']);
  });

  it('嵌套引用递归内联', () => {
    const { read } = recordingReader({
      'D:/w/b.md': 'B-BODY\n@c.md',
      'D:/w/c.md': 'C-CONTENT',
    });
    const result = expandAtImports('@b.md', 'D:/w', read, { sourcePath: 'D:/w/a.md' });
    expect(result.content).toBe('B-BODY\nC-CONTENT');
  });

  it('缺失文件保留原 @path token 不替换', () => {
    const { read } = recordingReader({});
    const result = expandAtImports('前 @missing.md 后', 'D:/w', read);
    expect(result.content).toBe('前 @missing.md 后');
    expect(result.warnings).toEqual([]);
  });

  it('环路 A→B→A 截断并告警', () => {
    const { read } = recordingReader({
      'D:/w/b.md': 'B-BODY\n@a.md',
    });
    const result = expandAtImports('@b.md', 'D:/w', read, { sourcePath: 'D:/w/a.md' });
    expect(result.content).toBe('B-BODY\n@a.md');
    expect(result.warnings.some((w) => w.includes('环路'))).toBe(true);
  });

  it('自引用被源文件注册拦截并告警', () => {
    const { read } = recordingReader({});
    const result = expandAtImports('@a.md', 'D:/w', read, { sourcePath: 'D:/w/a.md' });
    expect(result.content).toBe('@a.md');
    expect(result.warnings.some((w) => w.includes('环路'))).toBe(true);
  });

  it('深度超限后保留原 token 并告警', () => {
    const { read } = recordingReader({
      'D:/w/b.md': 'B-BODY\n@c.md',
      'D:/w/c.md': 'C-CONTENT',
    });
    const result = expandAtImports('@b.md', 'D:/w', read, {
      maxDepth: 1,
      sourcePath: 'D:/w/a.md',
    });
    expect(result.content).toBe('B-BODY\n@c.md');
    expect(result.content).not.toContain('C-CONTENT');
    expect(result.warnings.some((w) => w.includes('深度'))).toBe(true);
  });

  it('缺省深度上限为 5', () => {
    expect(AT_IMPORT_MAX_DEPTH).toBe(5);
  });

  it('展开预算缺省为 256；超限引用保留原 token 并告警', () => {
    expect(AT_IMPORT_MAX_EXPANSIONS).toBe(256);
    // info 构造 257 个唯一引用文件：前 256 个成功展开，第 257 个触发预算封顶
    const files: Record<string, string> = {};
    const refs: string[] = [];
    for (let i = 0; i < AT_IMPORT_MAX_EXPANSIONS + 1; i += 1) {
      files[`D:/w/f${i}.md`] = `BODY-${i}`;
      refs.push(`@f${i}.md`);
    }
    const { read } = recordingReader(files);
    const result = expandAtImports(refs.join('\n'), 'D:/w', read);
    expect(result.content).toContain('BODY-255');
    expect(result.content).not.toContain('BODY-256');
    expect(result.content).toContain('@f256.md');
    expect(result.warnings.some((w) => w.includes('预算'))).toBe(true);
  });

  it('单文件超限截断并告警', () => {
    const big = 'x'.repeat(AT_IMPORT_FILE_MAX_CHARS + 1);
    const { read } = recordingReader({ 'D:/w/big.md': big });
    const result = expandAtImports('@big.md', 'D:/w', read);
    expect(result.content.length).toBeLessThan(AT_IMPORT_FILE_MAX_CHARS + 100);
    expect(result.content).toContain('truncated');
    expect(result.warnings.some((w) => w.includes('超限'))).toBe(true);
  });

  it('~ 路径解析到注入的主目录', () => {
    const { read, reads } = recordingReader({ 'D:/home-u/notes.md': 'N' });
    const result = expandAtImports('@~/notes.md', 'D:/w', read, { home: 'D:/home-u' });
    expect(result.content).toBe('N');
    expect(reads).toEqual(['D:/home-u/notes.md']);
  });

  it('无引用内容原样返回且零读取', () => {
    const { read, reads } = recordingReader({});
    const src = '# 标题\n正文 contact user@host.com 无引用';
    const result = expandAtImports(src, 'D:/w', read);
    expect(result.content).toBe(src);
    expect(result.warnings).toEqual([]);
    expect(reads).toEqual([]);
  });

  it('缺省读取器走真实文件系统', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'at-import-'));
    try {
      fs.writeFileSync(path.join(dir, 'b.md'), 'REAL-B');
      fs.writeFileSync(path.join(dir, 'a.md'), '@b.md');
      const raw = fs.readFileSync(path.join(dir, 'a.md'), 'utf-8');
      const result = expandAtImports(raw, dir, defaultAtImportReader, {
        sourcePath: path.join(dir, 'a.md'),
      });
      expect(result.content).toBe('REAL-B');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
