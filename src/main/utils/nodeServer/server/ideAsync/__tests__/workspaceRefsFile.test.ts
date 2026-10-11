/**
 * workspaceRefsFile 单测 — 工作区仓库内参考项目清单文件（.yuna/references.json）。
 *
 * 覆盖：写后读往返、缺失回退 null、非法形状拒绝、脏项过滤、
 * resolveWorkspaceRefs 文件优先与 store 回退语义。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  readWorkspaceRefsFile,
  resolveWorkspaceRefs,
  writeWorkspaceRefsFile,
} from '../workspaceRefsFile';

/** 用例共享的临时主项目根 */
let mainRoot = '';

beforeAll(async () => {
  mainRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-refs-file-'));
});

afterAll(async () => {
  await fs.rm(mainRoot, { recursive: true, force: true });
});

describe('readWorkspaceRefsFile', () => {
  it('清单文件缺失时返回 null（交由调用方回退 store 记忆）', async () => {
    expect(readWorkspaceRefsFile(mainRoot)).toBeNull();
  });

  it('主项目根为空时返回 null', () => {
    expect(readWorkspaceRefsFile('')).toBeNull();
  });

  it('写后读往返一致', async () => {
    const refs = ['D:\\code\\a', 'D:\\code\\b'];
    await expect(writeWorkspaceRefsFile(mainRoot, refs)).resolves.toBe(true);
    expect(readWorkspaceRefsFile(mainRoot)).toEqual(refs);
  });

  it('非法 JSON 返回 null 不抛错', async () => {
    const file = path.join(mainRoot, '.yuna', 'references.json');
    await fs.writeFile(file, '{broken json', 'utf-8');
    expect(readWorkspaceRefsFile(mainRoot)).toBeNull();
  });

  it('refs 非数组的非法形状返回 null', async () => {
    const file = path.join(mainRoot, '.yuna', 'references.json');
    await fs.writeFile(file, JSON.stringify({ refs: 'nope' }), 'utf-8');
    expect(readWorkspaceRefsFile(mainRoot)).toBeNull();
  });

  it('读侧过滤非字符串与空白项并去重（保留合法数据不整表拒绝）', async () => {
    const file = path.join(mainRoot, '.yuna', 'references.json');
    await fs.writeFile(
      file,
      JSON.stringify({ refs: ['D:\\code\\a', '', 3, 'd:\\CODE\\A', 'D:\\code\\b'] }),
      'utf-8',
    );
    expect(readWorkspaceRefsFile(mainRoot)).toEqual(['D:\\code\\a', 'D:\\code\\b']);
  });
});

describe('writeWorkspaceRefsFile', () => {
  it('自动创建缺失的 .yuna 目录', async () => {
    const fresh = path.join(mainRoot, 'fresh-proj');
    await fs.mkdir(fresh, { recursive: true });
    await expect(writeWorkspaceRefsFile(fresh, ['X:\\ref'])).resolves.toBe(true);
    expect(readWorkspaceRefsFile(fresh)).toEqual(['X:\\ref']);
  });

  it('空清单也写入（显式清空语义，防止回退复活已移除项）', async () => {
    await expect(writeWorkspaceRefsFile(mainRoot, [])).resolves.toBe(true);
    expect(readWorkspaceRefsFile(mainRoot)).toEqual([]);
  });
});

describe('resolveWorkspaceRefs', () => {
  it('文件存在时文件清单为权威', async () => {
    const proj = path.join(mainRoot, 'auth-proj');
    await fs.mkdir(proj, { recursive: true });
    await writeWorkspaceRefsFile(proj, ['D:\\code\\from-file']);
    expect(resolveWorkspaceRefs(proj, ['D:\\code\\from-store'])).toEqual([
      'D:\\code\\from-file',
    ]);
  });

  it('文件缺失时回退 store 记忆（存量兼容）', () => {
    const proj = path.join(mainRoot, 'no-file-proj');
    expect(resolveWorkspaceRefs(proj, ['D:\\code\\from-store'])).toEqual([
      'D:\\code\\from-store',
    ]);
  });

  it('主项目根为空时回退 store 记忆（untitled/组合态无仓库文件）', () => {
    expect(resolveWorkspaceRefs('', ['D:\\code\\from-store'])).toEqual([
      'D:\\code\\from-store',
    ]);
  });
});
