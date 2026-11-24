/**
 * workspaceFileIndexService 测试：命中缓存、失效重建、mtime 投影。
 */

import { createWorkspaceFileIndexService } from '../workspaceFileIndexService';
import {
  createWorkspaceIndexSnapshotStore,
  type SnapshotDirEntry,
  type SnapshotIo,
} from '../workspaceIndexSnapshotStore';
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

  it('根迁移重建后新根重新遍历，同一迁移只重建一次', async () => {
    const tree: Record<string, WalkDirEntry[]> = {
      ...TREE,
      '/moved': [file('n.ts')],
    };
    const { io, calls } = makeIo(tree);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    const afterFirst = calls();

    expect(service.rebaseRoot('/ws', '/moved')).toBe(true);
    const moved = await service.list('/moved', opts());
    expect(moved).toEqual(['n.ts']);
    expect(calls()).toBeGreaterThan(afterFirst);

    const afterMoved = calls();
    expect(service.rebaseRoot('/ws', '/moved')).toBe(false);
    expect(await service.list('/moved', opts())).toEqual(['n.ts']);
    expect(calls()).toBe(afterMoved);
  });

  it('同目录迁移不重建索引', async () => {
    const { io, calls } = makeIo(TREE);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    const afterFirst = calls();

    expect(service.rebaseRoot('/ws', '/ws')).toBe(false);
    expect(await service.list('/ws', opts())).toEqual(['a.ts', 'sub/c.ts']);
    expect(calls()).toBe(afterFirst);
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

  it('在途单飞：并发同键查询共享一次遍历', async () => {
    const { io, calls } = makeDelayedIo(TREE);
    const service = createWorkspaceFileIndexService({ io });
    const [a, b] = await Promise.all([service.list('/ws', opts()), service.list('/ws', opts())]);
    expect(a).toEqual(['a.ts', 'sub/c.ts']);
    expect(b).toEqual(a);
    // info 单次遍历 = 根 + sub 共 2 次 readdir（串行双走会是 4）
    expect(calls()).toBe(2);
  });

  it('invalidate 后的新查询不复用失效前的在途遍历', async () => {
    // info 挂起式 readdir：手动放行，制造「失效时旧遍历仍在途」窗口
    const pending: Array<() => void> = [];
    let count = 0;
    const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
    const io: WalkIo = {
      readdir: async (target) => {
        count += 1;
        await new Promise<void>((resolve) => {
          pending.push(resolve);
        });
        return TREE[norm(target)] ?? [];
      },
      stat: async () => ({ mtimeMs: 0, size: 0, isFile: true }),
      join: (...parts) => norm(parts.join('/')),
    };
    const service = createWorkspaceFileIndexService({ io });
    const stale = service.list('/ws', opts());
    service.invalidate('/ws');
    const fresh = service.list('/ws', opts());
    // info 两个独立遍历各自触发首次 readdir（若复用旧在途则只会有一个挂起点）
    expect(pending.length).toBe(2);
    while (pending.length > 0) {
      const resolvers = pending.splice(0, pending.length);
      for (const resolve of resolvers) {
        resolve();
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const [staleOut, freshOut] = await Promise.all([stale, fresh]);
    expect(staleOut).toEqual(['a.ts', 'sub/c.ts']);
    expect(freshOut).toEqual(staleOut);
    // info 两次完整遍历 = 4 次 readdir；若错误复用旧在途则只有 2 次
    expect(count).toBe(4);
  });

  it('陈旧遍历结束不误删失效后新建的在途条目', async () => {
    // info 分步放行：制造「旧遍历已完成、新遍历仍在途」窗口，验证归属守卫
    const pending: Array<() => void> = [];
    let count = 0;
    const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
    const io: WalkIo = {
      readdir: async (target) => {
        count += 1;
        await new Promise<void>((resolve) => {
          pending.push(resolve);
        });
        return TREE[norm(target)] ?? [];
      },
      stat: async () => ({ mtimeMs: 0, size: 0, isFile: true }),
      join: (...parts) => norm(parts.join('/')),
    };
    const service = createWorkspaceFileIndexService({ io });
    const stale = service.list('/ws', opts());
    service.invalidate('/ws');
    const fresh = service.list('/ws', opts());
    expect(pending.length).toBe(2);
    // info 先放行旧遍历的根 readdir；推进后 pending=[新根, 旧 sub]
    pending.shift()?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pending.length).toBe(2);
    // info 放行旧遍历的 sub readdir（最后压入者），旧遍历至此完成
    pending.pop()?.();
    await stale;
    // info 新遍历仍在途：building 标记与在途条目都未被旧遍历误删
    expect(service.status('/ws')).toBe('building');
    const before = count;
    const third = service.list('/ws', opts());
    expect(count).toBe(before);
    expect(pending.length).toBe(1);
    pending.shift()?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    pending.shift()?.();
    const [freshOut, thirdOut] = await Promise.all([fresh, third]);
    expect(freshOut).toEqual(['a.ts', 'sub/c.ts']);
    expect(thirdOut).toEqual(freshOut);
    expect(count).toBe(4);
  });
});

/** 内存快照文件系统（持久化测试用） */
interface MemorySnapshotFs {
  /** 注入 IO */
  io: SnapshotIo;
  /** 文件表 */
  files: Map<string, string>;
  /** 覆盖写入 */
  put(target: string, data: string): void;
}

/** 快照路径归一 */
function snapshotNorm(target: string): string {
  return target.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
}

/** 创建内存快照文件系统 */
function makeSnapshotFs(): MemorySnapshotFs {
  const files = new Map<string, string>();
  const io: SnapshotIo = {
    readFile: async (target) => {
      const data = files.get(snapshotNorm(target));
      if (data === undefined) {
        throw new Error('ENOENT');
      }
      return data;
    },
    writeFile: async (target, data) => {
      files.set(snapshotNorm(target), data);
    },
    rename: async (from, to) => {
      const data = files.get(snapshotNorm(from));
      if (data === undefined) {
        throw new Error('ENOENT');
      }
      files.set(snapshotNorm(to), data);
      files.delete(snapshotNorm(from));
    },
    removeFile: async (target) => {
      files.delete(snapshotNorm(target));
    },
    mkdir: async () => {},
    readdir: async (dir) => {
      const prefix = `${snapshotNorm(dir)}/`;
      const out: SnapshotDirEntry[] = [];
      for (const [target, data] of files) {
        if (!target.startsWith(prefix)) {
          continue;
        }
        const rest = target.slice(prefix.length);
        if (rest.includes('/')) {
          continue;
        }
        out.push({ name: rest, isFile: true, mtimeMs: 0, size: data.length });
      }
      return out;
    },
    join: (...parts) => snapshotNorm(parts.join('/')),
  };
  return { io, files, put: (target, data) => files.set(snapshotNorm(target), data) };
}

/** 带人为延迟的内存 io（制造查询重叠窗口） */
function makeDelayedIo(
  tree: Record<string, WalkDirEntry[]>,
  delayMs = 5,
): { io: WalkIo; calls: () => number } {
  let count = 0;
  const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+/g, '/');
  const io: WalkIo = {
    readdir: async (target) => {
      count += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return tree[norm(target)] ?? [];
    },
    stat: async () => ({ mtimeMs: 0, size: 0, isFile: true }),
    join: (...parts) => norm(parts.join('/')),
  };
  return { io, calls: () => count };
}

describe('createWorkspaceFileIndexService 写后后台预热', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('invalidate 后去抖预热：下一轮查询命中热缓存零重扫', async () => {
    const { io, calls } = makeIo(TREE);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    const afterFirst = calls();
    service.invalidate('/ws');
    await jest.advanceTimersByTimeAsync(600);
    expect(calls()).toBeGreaterThan(afterFirst);
    const warmed = calls();
    await service.list('/ws', opts());
    expect(calls()).toBe(warmed);
  });

  it('去抖窗口内多次失效合并为一次预热', async () => {
    const { io, calls } = makeIo(TREE);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    const afterFirst = calls();
    service.invalidate('/ws');
    await jest.advanceTimersByTimeAsync(100);
    service.invalidate('/ws');
    await jest.advanceTimersByTimeAsync(100);
    service.invalidate('/ws');
    await jest.advanceTimersByTimeAsync(600);
    // info TREE 单次遍历 = 根 + sub 共 2 次 readdir
    expect(calls() - afterFirst).toBe(2);
  });

  it('注册过的所有遍历选项组合都会被预热', async () => {
    const { io, calls } = makeIo(TREE);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    await service.list('/ws', opts({ order: 'path' }));
    const after = calls();
    service.invalidate('/ws');
    await jest.advanceTimersByTimeAsync(600);
    // info 两个组合各重走一次 = 4 次 readdir
    expect(calls() - after).toBe(4);
  });

  it('未消费过的根失效不触发预热', async () => {
    const { io, calls } = makeIo(TREE);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    const after = calls();
    service.invalidate('/other');
    await jest.advanceTimersByTimeAsync(600);
    expect(calls()).toBe(after);
  });

  it('预热失败静默且后续查询仍可用', async () => {
    let failing = false;
    const base = makeIo(TREE);
    const io: WalkIo = {
      ...base.io,
      readdir: async (target) => {
        if (failing) {
          throw new Error('EIO');
        }
        return base.io.readdir(target);
      },
    };
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws', opts());
    failing = true;
    service.invalidate('/ws');
    await jest.advanceTimersByTimeAsync(600);
    failing = false;
    // info 越过空结果再校验窗口（200ms）后，查询触发重跑并恢复
    await jest.advanceTimersByTimeAsync(250);
    const again = await service.list('/ws', opts());
    expect(again).toEqual(['a.ts', 'sub/c.ts']);
  });
});

describe('createWorkspaceFileIndexService 快照持久化', () => {
  it('首次遍历落盘，重启后 warm 加载不再 readdir', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const { io, calls } = makeIo(TREE);

    const first = createWorkspaceFileIndexService({ io, snapshotStore: store });
    const out1 = await first.list('/ws', opts());
    await first.flush();
    expect(mem.files.size).toBe(1);

    const afterFirst = calls();
    const second = createWorkspaceFileIndexService({ io, snapshotStore: store });
    const out2 = await second.list('/ws', opts());
    expect(out2).toEqual(out1);
    // info warm 命中不触发 readdir，只做一次根 stat
    expect(calls()).toBe(afterFirst);
  });

  it('子树增量刷新后快照同步更新，重启 warm 命中新文件', async () => {
    const tree: Record<string, WalkDirEntry[]> = {
      '/ws': [file('a.ts'), dir('sub')],
      '/ws/sub': [file('c.ts')],
    };
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const { io, calls } = makeIo(tree);

    const service = createWorkspaceFileIndexService({ io, snapshotStore: store });
    await service.list('/ws', opts());
    await service.flush();

    tree['/ws/sub'] = [file('c.ts'), file('d.ts')];
    service.invalidate('/ws/sub/d.ts');
    const updated = await service.list('/ws', opts());
    expect(updated).toContain('sub/d.ts');
    await service.flush();

    const afterUpdate = calls();
    const restarted = createWorkspaceFileIndexService({ io, snapshotStore: store });
    const warm = await restarted.list('/ws', opts());
    expect(warm).toEqual(updated);
    expect(calls()).toBe(afterUpdate);
  });

  it('持久化快照损坏时安全重建并重写', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const { io, calls } = makeIo(TREE);

    const first = createWorkspaceFileIndexService({ io, snapshotStore: store });
    await first.list('/ws', opts());
    await first.flush();
    const [file] = [...mem.files.keys()];
    mem.put(file!, '{corrupt');

    const afterCorrupt = calls();
    const restarted = createWorkspaceFileIndexService({ io, snapshotStore: store });
    const rebuilt = await restarted.list('/ws', opts());
    expect(rebuilt).toEqual(['a.ts', 'sub/c.ts']);
    expect(calls()).toBeGreaterThan(afterCorrupt);

    await restarted.flush();
    const result = await store.load({ root: '/ws', options: opts(), rootMtimeMs: 0 });
    expect(result.status).toBe('warm');
  });

  it('根 mtime 变化时快照判为不匹配并重建', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const stats: Record<string, WalkStatInfo> = { '/ws': { mtimeMs: 5, size: 0, isFile: false } };
    const { io, calls } = makeIo(TREE, stats);

    const first = createWorkspaceFileIndexService({ io, snapshotStore: store });
    await first.list('/ws', opts());
    await first.flush();

    stats['/ws'] = { mtimeMs: 6, size: 0, isFile: false };
    const afterChange = calls();
    const restarted = createWorkspaceFileIndexService({ io, snapshotStore: store });
    const rebuilt = await restarted.list('/ws', opts());
    expect(rebuilt).toEqual(['a.ts', 'sub/c.ts']);
    expect(calls()).toBeGreaterThan(afterChange);
  });

  it('尚未消费任何根时收到写失效，保守清空上轮快照', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const { io } = makeIo(TREE);

    const first = createWorkspaceFileIndexService({ io, snapshotStore: store });
    await first.list('/ws', opts());
    await first.flush();
    expect(mem.files.size).toBe(1);

    // info 模拟重启后先收到写事件、尚未来得及查询索引
    const restarted = createWorkspaceFileIndexService({ io, snapshotStore: store });
    restarted.invalidate('/ws/sub/new.ts');
    await restarted.flush();
    expect(mem.files.size).toBe(0);
  });

  it('整根失效清理持久化快照，避免下次启动加载陈旧数据', async () => {
    jest.useFakeTimers();
    try {
      const mem = makeSnapshotFs();
      const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
      const { io } = makeIo(TREE);
      const service = createWorkspaceFileIndexService({ io, snapshotStore: store });

      await service.list('/ws', opts());
      await service.flush();
      service.invalidate('/ws');
      await service.flush();

      const result = await store.load({ root: '/ws', options: opts(), rootMtimeMs: 0 });
      expect(result.status).toBe('missing');
    } finally {
      jest.clearAllTimers();
      jest.useRealTimers();
    }
  });

  it('整库清空同时清理全部持久化快照', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const { io } = makeIo(TREE);
    const service = createWorkspaceFileIndexService({ io, snapshotStore: store });

    await service.list('/ws', opts());
    await service.flush();
    expect(mem.files.size).toBe(1);

    service.invalidate();
    await service.flush();
    expect(mem.files.size).toBe(0);
  });
});
