/**
 * workspaceWalkCore 忽略集单一来源接入测试：默认集复用、空白归一与 win32 大小写语义。
 */

import { DEFAULT_WORKSPACE_IGNORE_DIRS } from '../../../../nodeServer/server/ideAsync/workspaceIgnoreSet';
import {
  walkWorkspace,
  type WalkDirEntry,
  type WalkIo,
  type WalkRunOptions,
} from '../workspaceWalkCore';

/** 目录项 */
function dir(name: string): WalkDirEntry {
  return { name, isDirectory: true, isFile: false, isSymbolicLink: false };
}

/** 文件项 */
function file(name: string): WalkDirEntry {
  return { name, isDirectory: false, isFile: true, isSymbolicLink: false };
}

/** 内存文件系统适配层 */
function makeIo(tree: Record<string, WalkDirEntry[]>): WalkIo {
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
  return {
    readdir: async (target) => tree[norm(target)] ?? [],
    stat: async () => ({ mtimeMs: 0, size: 0, isFile: true }),
    join: (...parts) => norm(parts.join('/')),
  };
}

/** 遍历选项 */
function opts(overrides: Partial<WalkRunOptions> = {}): WalkRunOptions {
  return {
    includeDotDirs: false,
    ignoreDirs: DEFAULT_WORKSPACE_IGNORE_DIRS,
    maxFiles: 5000,
    followLinks: 'never',
    detail: 'minimal',
    order: 'unordered',
    ...overrides,
  };
}

/** Windows 专属大小写用例 */
const itOnWin32 = process.platform === 'win32' ? it : it.skip;

describe('walkWorkspace 忽略集单一来源', () => {
  const tree: Record<string, WalkDirEntry[]> = {
    '/ws': [file('a.ts'), dir('node_modules'), dir('dist'), dir('src')],
    '/ws/node_modules': [file('dep.js')],
    '/ws/dist': [file('bundle.js')],
    '/ws/src': [file('main.ts')],
  };

  it('复用默认忽略集跳过依赖与产物目录', async () => {
    const files = await walkWorkspace('/ws', opts(), makeIo(tree));
    const rels = files.map((entry) => entry.rel);
    expect(rels).toContain('a.ts');
    expect(rels).toContain('src/main.ts');
    expect(rels).not.toContain('node_modules/dep.js');
    expect(rels).not.toContain('dist/bundle.js');
  });

  it('调用方忽略集去除首尾空白后仍生效', async () => {
    const files = await walkWorkspace('/ws', opts({ ignoreDirs: [' node_modules '] }), makeIo(tree));
    const rels = files.map((entry) => entry.rel);
    expect(rels).not.toContain('node_modules/dep.js');
    // info dist 不在调用方忽略集内，正常产出
    expect(rels).toContain('dist/bundle.js');
  });

  itOnWin32('win32 目录名大小写不敏感命中忽略集', async () => {
    const caseTree: Record<string, WalkDirEntry[]> = {
      '/ws': [file('a.ts'), dir('NODE_MODULES')],
      '/ws/NODE_MODULES': [file('dep.js')],
    };
    const files = await walkWorkspace('/ws', opts({ ignoreDirs: ['node_modules'] }), makeIo(caseTree));
    expect(files.map((entry) => entry.rel)).toEqual(['a.ts']);
  });
});
