/**
 * workspaceFileIndexService 单源枚举/子树失效基准测试。
 *
 * 构造 10k 合成条目，计数 readdir/stat 调用，证明：
 * - 单源缓存快照：冷构建一次枚举，warm 查询零重扫（不重复 readdir/stat）；
 * - 子树失效：文件变更只重走所属目录子树，不再整根重建；
 * - 增量结果正确：删除/新增经局部刷新后与磁盘现状一致；
 * - detail=full 时局部刷新只补 stat 变更子树。
 */

import { createWorkspaceFileIndexService } from '../workspaceFileIndexService';
import type {
  WalkDirEntry,
  WalkIo,
  WalkRunOptions,
  WalkStatInfo,
} from '../workspaceWalkCore';

/** 目录数（每目录 100 文件，合计 10k） */
const DIR_COUNT = 100;
/** 每目录文件数 */
const FILES_PER_DIR = 100;

/** 构造目录项 */
function dir(name: string): WalkDirEntry {
  return { name, isDirectory: true, isFile: false, isSymbolicLink: false };
}

/** 构造文件项 */
function file(name: string): WalkDirEntry {
  return { name, isDirectory: false, isFile: true, isSymbolicLink: false };
}

/** 三位补零文件名（保证字典序稳定） */
function fileName(index: number): string {
  return `f${String(index).padStart(3, '0')}.ts`;
}

/** 构造 100 目录 × 100 文件的合成树 */
function buildTree(): Record<string, WalkDirEntry[]> {
  const tree: Record<string, WalkDirEntry[]> = {};
  const rootEntries: WalkDirEntry[] = [];
  for (let d = 0; d < DIR_COUNT; d += 1) {
    const dirName = `d${d}`;
    rootEntries.push(dir(dirName));
    tree[`/ws/${dirName}`] = Array.from({ length: FILES_PER_DIR }, (_, index) => file(fileName(index)));
  }
  tree['/ws'] = rootEntries;
  return tree;
}

/** 计数的内存 io */
function makeCountingIo(tree: Record<string, WalkDirEntry[]>): {
  io: WalkIo;
  readdirCount: () => number;
  statCount: () => number;
} {
  let readdirCount = 0;
  let statCount = 0;
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
  const io: WalkIo = {
    readdir: async (target) => {
      readdirCount += 1;
      return tree[norm(target)] ?? [];
    },
    stat: async (target): Promise<WalkStatInfo> => {
      statCount += 1;
      return { mtimeMs: norm(target).length, size: 1, isFile: true };
    },
    join: (...parts) => norm(parts.join('/')),
  };
  return { io, readdirCount: () => readdirCount, statCount: () => statCount };
}

/** 基础遍历选项 */
function opts(overrides: Partial<WalkRunOptions> = {}): WalkRunOptions {
  return {
    includeDotDirs: false,
    ignoreDirs: ['node_modules', 'dist'],
    maxFiles: Number.POSITIVE_INFINITY,
    followLinks: 'never',
    detail: 'minimal',
    order: 'path',
    ...overrides,
  };
}

describe('workspaceFileIndexService 单源枚举与子树失效（10k 条目）', () => {
  it('冷构建一次枚举，warm 查询零重扫（readdir/stat 不再重复）', async () => {
    const tree = buildTree();
    const { io, readdirCount, statCount } = makeCountingIo(tree);
    const service = createWorkspaceFileIndexService({ io });

    const cold = await service.list('/ws', opts());
    expect(cold).toHaveLength(DIR_COUNT * FILES_PER_DIR);
    // info 单次遍历 = 根 + 100 子目录，共 101 次 readdir；minimal 不 stat
    expect(readdirCount()).toBe(DIR_COUNT + 1);
    expect(statCount()).toBe(0);

    const warm = await service.list('/ws', opts());
    expect(warm).toEqual(cold);
    expect(readdirCount()).toBe(DIR_COUNT + 1);
    expect(statCount()).toBe(0);
  });

  it('单文件变更只重走所属目录子树，不再整根重建', async () => {
    const tree = buildTree();
    const { io, readdirCount } = makeCountingIo(tree);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    const afterCold = readdirCount();

    service.invalidateMany(['/ws/d50/f000.ts']);
    const refreshed = await service.list('/ws', opts());
    const delta = readdirCount() - afterCold;

    expect(refreshed).toHaveLength(DIR_COUNT * FILES_PER_DIR);
    expect(refreshed).toContain('d50/f000.ts');
    // info 只重走 /ws/d50 一个目录（整根重建会是 101）
    expect(delta).toBe(1);
  });

  it('删除/新增经局部刷新后与磁盘现状一致', async () => {
    const tree = buildTree();
    const { io, readdirCount } = makeCountingIo(tree);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    const afterCold = readdirCount();

    // info 模拟删除 d50/f000.ts
    tree['/ws/d50'] = tree['/ws/d50']!.filter((entry) => entry.name !== 'f000.ts');
    service.invalidateMany(['/ws/d50/f000.ts']);
    const afterDelete = await service.list('/ws', opts());
    expect(afterDelete).toHaveLength(DIR_COUNT * FILES_PER_DIR - 1);
    expect(afterDelete).not.toContain('d50/f000.ts');
    expect(readdirCount() - afterCold).toBe(1);

    // info 模拟重新新增该文件
    tree['/ws/d50'] = [file('f000.ts'), ...tree['/ws/d50']!];
    service.invalidateMany(['/ws/d50/f000.ts']);
    const afterAdd = await service.list('/ws', opts());
    expect(afterAdd).toHaveLength(DIR_COUNT * FILES_PER_DIR);
    expect(afterAdd).toContain('d50/f000.ts');
    expect(readdirCount() - afterCold).toBe(2);
  });

  it('detail=full 时局部刷新只 stat 变更子树', async () => {
    const tree = buildTree();
    const { io, readdirCount, statCount } = makeCountingIo(tree);
    const service = createWorkspaceFileIndexService({ io });
    const options = opts({ detail: 'full' });

    const cold = await service.listWithMtime('/ws', options);
    expect(cold).toHaveLength(DIR_COUNT * FILES_PER_DIR);
    expect(statCount()).toBe(DIR_COUNT * FILES_PER_DIR);
    const coldStat = statCount();
    const coldReaddir = readdirCount();

    service.invalidateMany(['/ws/d50/f000.ts']);
    const refreshed = await service.listWithMtime('/ws', options);
    expect(refreshed).toHaveLength(DIR_COUNT * FILES_PER_DIR);
    // info 只重走 1 个目录、只补 stat 该目录 100 个文件
    expect(readdirCount() - coldReaddir).toBe(1);
    expect(statCount() - coldStat).toBe(FILES_PER_DIR);
  });
});
