/**
 * workspaceContextBundleCore 单测：嵌套上下文派生、清单签名快照、索引重启复用与写后失效。
 */

import { createWorkspaceFileIndexService } from '../workspaceFileIndexService';
import { buildWorkspaceIndexSnapshot } from '../workspaceIndexSnapshotCore';
import type { SnapshotLoadResult, WorkspaceIndexSnapshotStore } from '../workspaceIndexSnapshotStore';
import type { WalkDirEntry, WalkIo, WalkRunOptions } from '../workspaceWalkCore';
import {
  computeWorkspaceFilesSignature,
  createSignatureSnapshotCache,
  deriveNestedContextCandidates,
} from '../workspaceContextBundleCore';

/** 目录项 */
function dir(name: string): WalkDirEntry {
  return { name, isDirectory: true, isFile: false, isSymbolicLink: false };
}

/** 文件项 */
function file(name: string): WalkDirEntry {
  return { name, isDirectory: false, isFile: true, isSymbolicLink: false };
}

/** 路径归一 */
function norm(target: string): string {
  return target.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
}

/** 遍历选项 */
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

/** 计数内存 io（readdir 次数可观测） */
function makeIo(tree: Record<string, WalkDirEntry[]>): { io: WalkIo; calls: () => number } {
  let count = 0;
  const io: WalkIo = {
    readdir: async (target) => {
      count += 1;
      return tree[norm(target)] ?? [];
    },
    stat: async () => ({ mtimeMs: 0, size: 0, isFile: false }),
    join: (...parts) => norm(parts.join('/')),
  };
  return { io, calls: () => count };
}

describe('deriveNestedContextCandidates 嵌套上下文派生', () => {
  it('保留深层规则文件，排除根级、噪音目录与非规则文件', () => {
    const files = [
      'AGENTS.md',
      'packages/ide/AGENTS.md',
      'packages/ide/CLAUDE.md',
      'docs/RULES.md',
      'node_modules/x/AGENTS.md',
      '.yuna/rules/keep.md',
      'src/index.ts',
    ];
    expect(deriveNestedContextCandidates(files)).toEqual([
      'docs/RULES.md',
      'packages/ide/AGENTS.md',
      'packages/ide/CLAUDE.md',
    ]);
  });

  it('去重排序并截断上限', () => {
    const many = Array.from({ length: 250 }, (_, index) => `d${index}/AGENTS.md`);
    expect(deriveNestedContextCandidates(many)).toHaveLength(200);
  });
});

describe('computeWorkspaceFilesSignature 清单签名', () => {
  it('同一清单签名稳定，清单变化签名变化', () => {
    const base = ['a.ts', 'sub/b.ts'];
    expect(computeWorkspaceFilesSignature(base)).toBe(computeWorkspaceFilesSignature([...base]));
    expect(computeWorkspaceFilesSignature(base)).not.toBe(computeWorkspaceFilesSignature(['a.ts']));
    expect(computeWorkspaceFilesSignature(base)).not.toBe(computeWorkspaceFilesSignature(['a.ts', 'sub/c.ts']));
  });
});

describe('createSignatureSnapshotCache 签名快照', () => {
  it('同签名复用、异签名重建且受容量上限约束', () => {
    const cache = createSignatureSnapshotCache<number>(2);
    let builds = 0;
    const build = (): number => {
      builds += 1;
      return builds;
    };
    expect(cache.resolve('s1', build)).toBe(1);
    expect(cache.resolve('s1', build)).toBe(1);
    expect(builds).toBe(1);
    expect(cache.resolve('s2', build)).toBe(2);
    // info 超容量淘汰最旧（s1），再次查询 s1 重建
    cache.resolve('s3', build);
    expect(cache.size).toBe(2);
    expect(cache.resolve('s1', build)).toBe(4);
  });
});

describe('工作区索引作为唯一遍历来源', () => {
  it('重启后复用持久化快照（warm 命中零 readdir）', async () => {
    const tree = { '/ws': [file('a.ts'), dir('sub')], '/ws/sub': [file('b.ts')] };
    const { io, calls } = makeIo(tree);
    const entry = { rel: 'a.ts', type: 'file' as const };
    const snapshot = buildWorkspaceIndexSnapshot({
      root: '/ws',
      options: opts(),
      entries: [entry],
      rootMtimeMs: 0,
      truncated: false,
    });
    const store: WorkspaceIndexSnapshotStore = {
      load: async (): Promise<SnapshotLoadResult> => ({ status: 'warm', snapshot }),
      save: async () => true,
      remove: async () => {},
      removeRoot: async () => {},
      clear: async () => {},
      prune: async () => {},
    };
    const service = createWorkspaceFileIndexService({ io, snapshotStore: store });
    expect(await service.list('/ws', opts())).toEqual(['a.ts']);
    expect(calls()).toBe(0);
  });

  it('写后失效：新增文件触发子树重走并出现在清单', async () => {
    const tree: Record<string, WalkDirEntry[]> = { '/ws': [dir('sub')], '/ws/sub': [file('a.ts')] };
    const { io, calls } = makeIo(tree);
    const service = createWorkspaceFileIndexService({ io });
    expect(await service.list('/ws', opts())).toEqual(['sub/a.ts']);
    const before = calls();

    tree['/ws/sub'] = [file('a.ts'), file('AGENTS.md')];
    service.invalidate('/ws/sub/AGENTS.md');
    expect(await service.list('/ws', opts())).toEqual(['sub/a.ts', 'sub/AGENTS.md']);
    expect(calls()).toBeGreaterThan(before);
  });
});
