/**
 * workspaceFileIndexService 测试：命中缓存、失效重建、mtime 投影。
 */

import { createWorkspaceFileIndexService } from '../workspaceFileIndexService';
import type { WalkDirEntry, WalkIo, WalkRunOptions, WalkStatInfo } from '../workspaceWalkCore';

function dir(name: string): WalkDirEntry {
  return { name, isDirectory: true, isFile: false, isSymbolicLink: false };
}
function file(name: string): WalkDirEntry {
  return { name, isDirectory: false, isFile: true, isSymbolicLink: false };
}

/** 计数的内存 io */
function makeIo(tree: Record<string, WalkDirEntry[]>, stats: Record<string, WalkStatInfo> = {}): {
  io: WalkIo;
  calls: () => number;
} {
  let count = 0;
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
  const io: WalkIo = {
    readdir: async (target) => {
      count += 1;
      return tree[norm(target)] ?? [];
    },
    stat: async (target) => stats[norm(target)] ?? { mtimeMs: 0, size: 0, isFile: true },
    join: (...parts) => norm(parts.join('/')),
  };
  return { io, calls: () => count };
}

const TREE: Record<string, WalkDirEntry[]> = {
  '/ws': [file('a.ts'), dir('sub')],
  '/ws/sub': [file('c.ts')],
};

function opts(overrides: Partial<WalkRunOptions> = {}): WalkRunOptions {
  return {
    includeDotDirs: false,
    ignoreDirs: ['node_modules'],
    maxFiles: 5000,
    followLinks: 'never',
    detail: 'minimal',
    order: 'unordered',
    ...overrides,
  };
}

describe('createWorkspaceFileIndexService', () => {
  it('首次遍历，TTL 内二次查询命中缓存不重扫', async () => {
    const { io, calls } = makeIo(TREE);
    const service = createWorkspaceFileIndexService({ io });
    const first = await service.list('/ws', opts());
    expect(first).toEqual(['a.ts', 'sub/c.ts']);
    const afterFirst = calls();
    const second = await service.list('/ws', opts());
    expect(second).toEqual(first);
    expect(calls()).toBe(afterFirst);
  });

  it('invalidate 后重新遍历', async () => {
    const { io, calls } = makeIo(TREE);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    const afterFirst = calls();
    service.invalidate('/ws');
    await service.list('/ws', opts());
    expect(calls()).toBeGreaterThan(afterFirst);
  });

  it('listWithMtime 返回文件 mtime', async () => {
    const { io } = makeIo(TREE, { '/ws/a.ts': { mtimeMs: 7, size: 3, isFile: true } });
    const service = createWorkspaceFileIndexService({ io });
    const out = await service.listWithMtime('/ws', opts({ detail: 'full' }));
    expect(out).toContainEqual({ rel: 'a.ts', mtimeMs: 7 });
  });

  it('status 空闲时为 ready', async () => {
    const { io } = makeIo(TREE);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    expect(service.status('/ws')).toBe('ready');
  });
});
