/**
 * workspaceWalkCore 测试：忽略集/点目录、排序、上限、detail、followLinks、错误策略。
 */

import {
  walkWorkspace,
  type WalkDirEntry,
  type WalkIo,
  type WalkRunOptions,
  type WalkStatInfo,
} from '../workspaceWalkCore';

/** 构造目录项 */
function dir(name: string): WalkDirEntry {
  return { name, isDirectory: true, isFile: false, isSymbolicLink: false };
}
function file(name: string): WalkDirEntry {
  return { name, isDirectory: false, isFile: true, isSymbolicLink: false };
}
function link(name: string): WalkDirEntry {
  return { name, isDirectory: true, isFile: false, isSymbolicLink: true };
}

/** 内存文件系统适配层 */
function makeIo(
  tree: Record<string, WalkDirEntry[]>,
  stats: Record<string, WalkStatInfo> = {},
  unreadable: string[] = [],
): WalkIo {
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
  return {
    readdir: async (target) => {
      const key = norm(target);
      if (unreadable.includes(key)) {
        throw new Error('EACCES');
      }
      return tree[key] ?? [];
    },
    stat: async (target) => stats[norm(target)] ?? { mtimeMs: 0, size: 0, isFile: true },
    join: (...parts) => norm(parts.join('/')),
  };
}

/** 基础遍历选项 */
function opts(overrides: Partial<WalkRunOptions> = {}): WalkRunOptions {
  return {
    includeDotDirs: false,
    ignoreDirs: ['node_modules', '.git'],
    maxFiles: 5000,
    followLinks: 'never',
    detail: 'minimal',
    order: 'unordered',
    ...overrides,
  };
}

const TREE: Record<string, WalkDirEntry[]> = {
  '/ws': [file('b.md'), file('a.ts'), dir('sub'), dir('node_modules'), dir('.hidden'), link('link')],
  '/ws/sub': [file('c.ts')],
  '/ws/node_modules': [file('dep.js')],
  '/ws/.hidden': [file('h.ts')],
  '/ws/link': [file('l.ts')],
};

/** 取文件相对路径列表 */
function rels(entries: Array<{ rel: string; type: string }>): string[] {
  return entries.filter((e) => e.type === 'file').map((e) => e.rel);
}

describe('walkWorkspace', () => {
  it('跳过忽略集目录与点目录/符号链接', async () => {
    const out = await walkWorkspace('/ws', opts(), makeIo(TREE));
    expect(rels(out)).toEqual(['b.md', 'a.ts', 'sub/c.ts']);
  });

  it('includeDotDirs 纳入点目录', async () => {
    const out = await walkWorkspace('/ws', opts({ includeDotDirs: true }), makeIo(TREE));
    expect(rels(out)).toContain('.hidden/h.ts');
  });

  it('order=path 每层按名排序（确定性）', async () => {
    const out = await walkWorkspace('/ws', opts({ order: 'path' }), makeIo(TREE));
    expect(rels(out)).toEqual(['a.ts', 'b.md', 'sub/c.ts']);
  });

  it('maxFiles 截断', async () => {
    const out = await walkWorkspace('/ws', opts({ maxFiles: 1 }), makeIo(TREE));
    expect(rels(out)).toHaveLength(1);
  });

  it('detail=full 为文件补充 mtime/size', async () => {
    const io = makeIo(TREE, { '/ws/a.ts': { mtimeMs: 123, size: 10, isFile: true } });
    const out = await walkWorkspace('/ws', opts({ detail: 'full', order: 'path' }), io);
    const a = out.find((e) => e.rel === 'a.ts');
    expect(a?.mtimeMs).toBe(123);
    expect(a?.size).toBe(10);
  });

  it('followLinks=always 跟随符号链接目录', async () => {
    const out = await walkWorkspace('/ws', opts({ followLinks: 'always' }), makeIo(TREE));
    expect(rels(out)).toContain('link/l.ts');
  });

  it('目录打开错误经 onDirError 上报后继续', async () => {
    const errors: string[] = [];
    const out = await walkWorkspace(
      '/ws',
      opts(),
      makeIo(TREE, {}, ['/ws/sub']),
      (dirPath) => errors.push(dirPath),
    );
    expect(errors).toContain('/ws/sub');
    expect(rels(out)).toContain('a.ts');
  });
});
