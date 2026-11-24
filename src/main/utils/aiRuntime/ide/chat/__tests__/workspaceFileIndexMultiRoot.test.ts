/**
 * workspaceFileIndexMultiRoot 测试：多根共享索引、根增删隔离、深层目录新鲜度与快照重建。
 */

import { createWorkspaceFileIndexService } from '../workspaceFileIndexService';
import {
  DEFAULT_SNAPSHOT_DEEP_UNAVAILABLE_MAX_AGE_MS,
  MAX_SNAPSHOT_DIR_MTIMES,
  computeSnapshotDirMtimeSampleLimit,
  buildWorkspaceIndexSnapshot,
} from '../workspaceIndexSnapshotCore';
import {
  createWorkspaceIndexSnapshotStore,
  type SnapshotDirEntry,
  type SnapshotIo,
} from '../workspaceIndexSnapshotStore';
import type { WalkDirEntry, WalkIo, WalkRunOptions, WalkStatInfo } from '../workspaceWalkCore';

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

/** 计数内存 io（按目录累计 readdir 次数） */
function makeIo(
  tree: Record<string, WalkDirEntry[]>,
  stats: Record<string, WalkStatInfo> = {},
): { io: WalkIo; calls: () => number; callsOf: (target: string) => number } {
  let count = 0;
  const perDir = new Map<string, number>();
  const io: WalkIo = {
    readdir: async (target) => {
      count += 1;
      const key = norm(target);
      perDir.set(key, (perDir.get(key) ?? 0) + 1);
      return tree[key] ?? [];
    },
    stat: async (target) => stats[norm(target)] ?? { mtimeMs: 0, size: 0, isFile: true },
    join: (...parts) => norm(parts.join('/')),
  };
  return { io, calls: () => count, callsOf: (target) => perDir.get(norm(target)) ?? 0 };
}

/** 内存快照文件系统 */
interface MemorySnapshotFs {
  /** 注入 IO */
  io: SnapshotIo;
  /** 文件表 */
  files: Map<string, string>;
  /** 覆盖写入 */
  put(target: string, data: string): void;
  /** 文件列表 */
  names(): string[];
}

/** 创建内存快照文件系统 */
function makeSnapshotFs(): MemorySnapshotFs {
  const files = new Map<string, string>();
  const io: SnapshotIo = {
    readFile: async (target) => {
      const data = files.get(norm(target));
      if (data === undefined) {
        throw new Error('ENOENT');
      }
      return data;
    },
    writeFile: async (target, data) => {
      files.set(norm(target), data);
    },
    rename: async (from, to) => {
      const data = files.get(norm(from));
      if (data === undefined) {
        throw new Error('ENOENT');
      }
      files.set(norm(to), data);
      files.delete(norm(from));
    },
    removeFile: async (target) => {
      files.delete(norm(target));
    },
    mkdir: async () => {},
    readdir: async (target) => {
      const prefix = `${norm(target)}/`;
      const out: SnapshotDirEntry[] = [];
      for (const [targetPath, data] of files) {
        if (!targetPath.startsWith(prefix)) {
          continue;
        }
        const rest = targetPath.slice(prefix.length);
        if (rest.includes('/')) {
          continue;
        }
        out.push({ name: rest, isFile: true, mtimeMs: 0, size: data.length });
      }
      return out;
    },
    join: (...parts) => norm(parts.join('/')),
  };
  return {
    io,
    files,
    put: (target, data) => files.set(norm(target), data),
    names: () => [...files.keys()],
  };
}

const TREE_A: Record<string, WalkDirEntry[]> = {
  '/ws-a': [file('a.ts'), dir('sub')],
  '/ws-a/sub': [file('c.ts')],
};

const TREE_B: Record<string, WalkDirEntry[]> = {
  '/ws-b': [file('b.ts')],
};

describe('多根共享索引', () => {
  it('多个根共享同一缓存实例：各自只遍历一次，重复查询零重扫', async () => {
    const { io, calls } = makeIo({ ...TREE_A, ...TREE_B });
    const service = createWorkspaceFileIndexService({ io });

    expect(await service.list('/ws-a', opts())).toEqual(['a.ts', 'sub/c.ts']);
    expect(await service.list('/ws-b', opts())).toEqual(['b.ts']);
    const afterFirst = calls();

    expect(await service.list('/ws-a', opts())).toEqual(['a.ts', 'sub/c.ts']);
    expect(await service.list('/ws-b', opts())).toEqual(['b.ts']);
    expect(calls()).toBe(afterFirst);
  });

  it('规范化根键：尾斜杠/反斜杠/重复分隔符共享同一次遍历', async () => {
    const { io, calls } = makeIo({ '/ws': [file('a.ts')] });
    const service = createWorkspaceFileIndexService({ io });

    expect(await service.list('/ws', opts())).toEqual(['a.ts']);
    expect(await service.list('/ws/', opts())).toEqual(['a.ts']);
    expect(await service.list('\\ws', opts())).toEqual(['a.ts']);
    expect(await service.list('/ws//', opts())).toEqual(['a.ts']);
    expect(calls()).toBe(1);
  });

  it('规范化根键：重复分隔符折叠后共享缓存', async () => {
    const { io, calls } = makeIo({ '/ws/sub': [file('a.ts')] });
    const service = createWorkspaceFileIndexService({ io });

    expect(await service.list('/ws/sub', opts())).toEqual(['a.ts']);
    expect(await service.list('/ws//sub', opts())).toEqual(['a.ts']);
    expect(await service.list('\\ws\\sub', opts())).toEqual(['a.ts']);
    expect(calls()).toBe(1);
  });
});

describe('根增删隔离', () => {
  it('新增根只遍历新根，既有根保持热缓存', async () => {
    const { io, calls, callsOf } = makeIo({ ...TREE_A, ...TREE_B });
    const service = createWorkspaceFileIndexService({ io });

    await service.list('/ws-a', opts());
    const afterA = calls();
    expect(await service.list('/ws-b', opts())).toEqual(['b.ts']);
    expect(calls()).toBe(afterA + 1);
    expect(callsOf('/ws-a')).toBe(1);
  });

  it('子树失效只重走对应根子树，其他根缓存不动', async () => {
    const { io, callsOf } = makeIo({ ...TREE_A, ...TREE_B });
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws-a', opts());
    await service.list('/ws-b', opts());

    service.invalidate('/ws-a/sub/new.ts');
    expect(await service.list('/ws-a', opts())).toEqual(['a.ts', 'sub/c.ts']);
    expect(callsOf('/ws-a/sub')).toBe(2);

    const beforeB = callsOf('/ws-b');
    expect(await service.list('/ws-b', opts())).toEqual(['b.ts']);
    expect(callsOf('/ws-b')).toBe(beforeB);
  });

  it('根移除只丢弃该根缓存，其他根保持热缓存', async () => {
    const { io, callsOf } = makeIo({ ...TREE_A, ...TREE_B });
    const service = createWorkspaceFileIndexService({ io });
    await service.list('/ws-a', opts());
    await service.list('/ws-b', opts());

    service.invalidate('/ws-a');
    expect(await service.list('/ws-a', opts())).toEqual(['a.ts', 'sub/c.ts']);
    expect(callsOf('/ws-a')).toBe(2);

    const beforeB = callsOf('/ws-b');
    expect(await service.list('/ws-b', opts())).toEqual(['b.ts']);
    expect(callsOf('/ws-b')).toBe(beforeB);
  });

  it('未注册根收到写事件时只清理该子树祖先的持久化快照', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const { io } = makeIo({ ...TREE_A, ...TREE_B });

    const seeded = createWorkspaceFileIndexService({ io, snapshotStore: store });
    await seeded.list('/ws-a', opts());
    await seeded.list('/ws-b', opts());
    await seeded.flush();
    expect(mem.names()).toHaveLength(2);

    // info 模拟重启后先收到写事件、尚未来得及查询索引
    const restarted = createWorkspaceFileIndexService({ io, snapshotStore: store });
    restarted.invalidate('/ws-a/removed.ts');
    await restarted.flush();

    expect((await store.load({ root: '/ws-a', options: opts(), rootMtimeMs: 0 })).status).toBe('missing');
    expect((await store.load({ root: '/ws-b', options: opts(), rootMtimeMs: 0 })).status).toBe('warm');
  });
});

describe('深层目录快照新鲜度', () => {
  const DEEP_TREE: Record<string, WalkDirEntry[]> = {
    '/ws': [dir('deep')],
    '/ws/deep': [dir('inner')],
    '/ws/deep/inner': [file('f.ts')],
  };

  it('深层目录 mtime 变化使快照不 warm 并重建', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const stats: Record<string, WalkStatInfo> = {
      '/ws/deep': { mtimeMs: 10, size: 0, isFile: false },
      '/ws/deep/inner': { mtimeMs: 20, size: 0, isFile: false },
    };
    const { io, calls } = makeIo(DEEP_TREE, stats);

    const first = createWorkspaceFileIndexService({ io, snapshotStore: store });
    expect(await first.list('/ws', opts())).toEqual(['deep/inner/f.ts']);
    await first.flush();

    // info 根目录 mtime 不变，仅深层目录变化（应用关闭期间新增/删除文件的典型场景）
    stats['/ws/deep/inner'] = { mtimeMs: 99, size: 0, isFile: false };
    const afterFirst = calls();
    const restarted = createWorkspaceFileIndexService({ io, snapshotStore: store });
    expect(await restarted.list('/ws', opts())).toEqual(['deep/inner/f.ts']);
    expect(calls()).toBeGreaterThan(afterFirst);
  });

  it('深层目录未变化时重启 warm 命中且零 readdir', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const stats: Record<string, WalkStatInfo> = {
      '/ws/deep': { mtimeMs: 10, size: 0, isFile: false },
      '/ws/deep/inner': { mtimeMs: 20, size: 0, isFile: false },
    };
    const { io, calls } = makeIo(DEEP_TREE, stats);

    const first = createWorkspaceFileIndexService({ io, snapshotStore: store });
    await first.list('/ws', opts());
    await first.flush();

    const afterFirst = calls();
    const restarted = createWorkspaceFileIndexService({ io, snapshotStore: store });
    expect(await restarted.list('/ws', opts())).toEqual(['deep/inner/f.ts']);
    expect(calls()).toBe(afterFirst);
  });

  it('快照不含深层目录链时按 TTL 上限失效', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const snapshot = buildWorkspaceIndexSnapshot({
      root: '/ws',
      options: opts(),
      entries: [{ rel: 'a.ts', type: 'file' }],
      rootMtimeMs: 0,
      truncated: false,
      now: 1000,
    });
    await store.save(snapshot);

    const result = await store.load({
      root: '/ws',
      options: opts(),
      rootMtimeMs: 0,
      now: 1000 + DEFAULT_SNAPSHOT_DEEP_UNAVAILABLE_MAX_AGE_MS + 1,
    });
    expect(result.status).toBe('stale');
  });

  it('快照版本不符时安全重建并重写', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const { io, calls } = makeIo(DEEP_TREE, {
      '/ws/deep': { mtimeMs: 10, size: 0, isFile: false },
      '/ws/deep/inner': { mtimeMs: 20, size: 0, isFile: false },
    });

    const first = createWorkspaceFileIndexService({ io, snapshotStore: store });
    await first.list('/ws', opts());
    await first.flush();
    const [snapshotFile] = mem.names();
    mem.put(snapshotFile!, JSON.stringify({ v: 99 }));

    const afterFirst = calls();
    const restarted = createWorkspaceFileIndexService({ io, snapshotStore: store });
    expect(await restarted.list('/ws', opts())).toEqual(['deep/inner/f.ts']);
    expect(calls()).toBeGreaterThan(afterFirst);
    await restarted.flush();
    expect((await store.load({ root: '/ws', options: opts(), rootMtimeMs: 0 })).status).toBe('warm');
  });
});

describe('多根快照隔离', () => {
  it('根 mtime 变化只失效对应根的持久化快照，其他根 warm 命中', async () => {
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const stats: Record<string, WalkStatInfo> = {
      '/ws-a': { mtimeMs: 1, size: 0, isFile: false },
      '/ws-b': { mtimeMs: 2, size: 0, isFile: false },
    };
    const { io, callsOf } = makeIo({ ...TREE_A, ...TREE_B }, stats);

    const seeded = createWorkspaceFileIndexService({ io, snapshotStore: store });
    await seeded.list('/ws-a', opts());
    await seeded.list('/ws-b', opts());
    await seeded.flush();

    stats['/ws-a'] = { mtimeMs: 3, size: 0, isFile: false };
    const restarted = createWorkspaceFileIndexService({ io, snapshotStore: store });
    expect(await restarted.list('/ws-a', opts())).toEqual(['a.ts', 'sub/c.ts']);
    expect(callsOf('/ws-a')).toBe(2);

    const beforeB = callsOf('/ws-b');
    expect(await restarted.list('/ws-b', opts())).toEqual(['b.ts']);
    expect(callsOf('/ws-b')).toBe(beforeB);
  });
});

/** Windows 语义内存 io（盘符路径查找大小写不敏感，模拟 NTFS） */
function makeWindowsIo(
  tree: Record<string, WalkDirEntry[]>,
): { io: WalkIo; calls: () => number; callsOf: (target: string) => number } {
  let count = 0;
  const perDir = new Map<string, number>();
  const norm = (target: string): string =>
    target.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase();
  const io: WalkIo = {
    readdir: async (target) => {
      count += 1;
      const key = norm(target);
      perDir.set(key, (perDir.get(key) ?? 0) + 1);
      return tree[key] ?? [];
    },
    stat: async () => ({ mtimeMs: 0, size: 0, isFile: true }),
    join: (...parts) => parts.join('/'),
  };
  return { io, calls: () => count, callsOf: (target) => perDir.get(norm(target)) ?? 0 };
}

describe('Windows 盘符根大小写折叠', () => {
  const TREE_WIN: Record<string, WalkDirEntry[]> = {
    'c:/foo': [file('Root.ts'), dir('Sub')],
    'c:/foo/sub': [file('Child.ts')],
  };

  it('盘符/路径大小写不同共享同一次遍历与缓存', async () => {
    const { io, calls } = makeWindowsIo(TREE_WIN);
    const service = createWorkspaceFileIndexService({ io });

    expect(await service.list('C:\\Foo', opts())).toEqual(['Root.ts', 'Sub/Child.ts']);
    expect(await service.list('c:\\foo', opts())).toEqual(['Root.ts', 'Sub/Child.ts']);
    expect(await service.list('C:/FOO/', opts())).toEqual(['Root.ts', 'Sub/Child.ts']);
    // info 单次遍历 = 根 + Sub 共 2 次 readdir
    expect(calls()).toBe(2);
  });

  it('大小写不同的事件路径仍按子树增量刷新且保留磁盘真实大小写', async () => {
    const tree: Record<string, WalkDirEntry[]> = {
      'c:/foo': [file('Root.ts'), dir('Sub')],
      'c:/foo/sub': [file('Child.ts')],
    };
    const { io, callsOf } = makeWindowsIo(tree);
    const service = createWorkspaceFileIndexService({ io });
    await service.list('C:\\Foo', opts());

    tree['c:/foo/sub'] = [file('Child.ts'), file('New.ts')];
    service.invalidate('C:\\Foo\\Sub\\New.ts');
    expect(await service.list('c:\\foo', opts())).toEqual(['Root.ts', 'Sub/Child.ts', 'Sub/New.ts']);
    expect(callsOf('c:/foo/Sub')).toBe(2);
  });
});

describe('UNC 与非 Windows 根保持大小写语义', () => {
  const TREE_CASE: Record<string, WalkDirEntry[]> = {
    '/Server/Share': [file('upper.ts')],
    '/server/share': [file('lower.ts')],
    '/WS': [file('upper-root.ts')],
    '/ws': [file('lower-root.ts')],
  };

  it('UNC 大小写不同视为不同根，同大小写尾斜杠共享', async () => {
    const { io, calls } = makeIo(TREE_CASE);
    const service = createWorkspaceFileIndexService({ io });

    expect(await service.list('\\\\Server\\Share', opts())).toEqual(['upper.ts']);
    expect(await service.list('//Server/Share/', opts())).toEqual(['upper.ts']);
    const afterUpper = calls();
    expect(await service.list('\\\\server\\share', opts())).toEqual(['lower.ts']);
    expect(calls()).toBe(afterUpper + 1);
  });

  it('非 Windows 根大小写不同视为不同根', async () => {
    const { io, calls } = makeIo(TREE_CASE);
    const service = createWorkspaceFileIndexService({ io });

    expect(await service.list('/WS', opts())).toEqual(['upper-root.ts']);
    const afterUpper = calls();
    expect(await service.list('/ws', opts())).toEqual(['lower-root.ts']);
    expect(calls()).toBe(afterUpper + 1);
  });
});

describe('深层目录 mtime 自适应采样', () => {
  /** 构造指定数量同深度目录的树与 stat 表 */
  function makeWideTree(count: number): {
    tree: Record<string, WalkDirEntry[]>;
    stats: Record<string, WalkStatInfo>;
  } {
    const tree: Record<string, WalkDirEntry[]> = { '/ws': [] };
    const stats: Record<string, WalkStatInfo> = {};
    for (let index = 0; index < count; index += 1) {
      const name = `d${String(index).padStart(3, '0')}`;
      tree['/ws']!.push(dir(name));
      tree[`/ws/${name}`] = [file('f.ts')];
      stats[`/ws/${name}`] = { mtimeMs: 100, size: 0, isFile: false };
    }
    return { tree, stats };
  }

  it('目录规模超过固定 128 时自适应采样覆盖全部目录并检出深层变化', async () => {
    const count = 200;
    expect(computeSnapshotDirMtimeSampleLimit({ dirCount: count, maxDepth: 1 })).toBe(count);
    expect(MAX_SNAPSHOT_DIR_MTIMES).toBeGreaterThan(128);

    const { tree, stats } = makeWideTree(count);
    const mem = makeSnapshotFs();
    const store = createWorkspaceIndexSnapshotStore({ dir: '/snap', io: mem.io });
    const { io, calls } = makeIo(tree, stats);

    const first = createWorkspaceFileIndexService({ io, snapshotStore: store });
    expect(await first.list('/ws', opts())).toHaveLength(count);
    await first.flush();

    // info 改动排序末端的目录：固定 128 采样会遗漏，自适应采样应覆盖
    stats['/ws/d199'] = { mtimeMs: 999, size: 0, isFile: false };
    const afterFirst = calls();
    const restarted = createWorkspaceFileIndexService({ io, snapshotStore: store });
    expect(await restarted.list('/ws', opts())).toHaveLength(count);
    expect(calls()).toBeGreaterThan(afterFirst);
  });
});
