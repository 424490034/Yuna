/**
 * workspaceIndexSnapshotStore 测试：round-trip、损坏/陈旧回退、原子写、容量清理与根隔离。
 */

import {
  MAX_SNAPSHOT_ENTRIES,
  buildWorkspaceIndexSnapshot,
  type SnapshotWalkOptionsLike,
  type WorkspaceIndexSnapshot,
} from '../workspaceIndexSnapshotCore';
import {
  createWorkspaceIndexSnapshotStore,
  type SnapshotDirEntry,
  type SnapshotIo,
} from '../workspaceIndexSnapshotStore';
import type { CollectedEntry } from '../workspaceWalkCore';

/** 测试遍历选项 */
function walkOptions(overrides: Partial<SnapshotWalkOptionsLike> = {}): SnapshotWalkOptionsLike {
  return {
    includeDotDirs: false,
    ignoreDirs: ['node_modules'],
    maxFiles: 5000,
    followLinks: 'never',
    detail: 'minimal',
    order: 'path',
    ...overrides,
  };
}

/** 测试条目 */
const ENTRIES: CollectedEntry[] = [
  { rel: 'a.ts', type: 'file', mtimeMs: 11, size: 1 },
  { rel: 'sub', type: 'dir' },
  { rel: 'sub/b.ts', type: 'file', mtimeMs: 22, size: 2 },
];

/** 内存文件系统（记录文本、mtime 与幽灵目录） */
interface MemoryFs {
  /** 注入 IO */
  io: SnapshotIo;
  /** 文件表（路径 → 内容 + mtime） */
  files: Map<string, { data: string; mtimeMs: number }>;
  /** 推进时钟 */
  clock: { value: number };
  /** 写入文件（测试直写） */
  put(target: string, data: string, mtimeMs?: number): void;
  /** 读取文件内容 */
  read(target: string): string | undefined;
}

/** 路径归一 */
function norm(target: string): string {
  return target.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
}

/** 创建内存文件系统 */
function createMemoryFs(): MemoryFs {
  const files = new Map<string, { data: string; mtimeMs: number }>();
  const clock = { value: 10_000 };
  const io: SnapshotIo = {
    readFile: async (target) => {
      const entry = files.get(norm(target));
      if (!entry) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }
      return entry.data;
    },
    writeFile: async (target, data) => {
      files.set(norm(target), { data, mtimeMs: clock.value });
    },
    rename: async (from, to) => {
      const entry = files.get(norm(from));
      if (!entry) {
        throw new Error('ENOENT');
      }
      files.set(norm(to), entry);
      files.delete(norm(from));
    },
    removeFile: async (target) => {
      const key = norm(target);
      if (!files.delete(key)) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }
    },
    mkdir: async () => {},
    readdir: async (dir) => {
      const prefix = `${norm(dir)}/`;
      const out: SnapshotDirEntry[] = [];
      for (const [target, entry] of files) {
        if (!target.startsWith(prefix)) {
          continue;
        }
        const rest = target.slice(prefix.length);
        if (rest.includes('/')) {
          continue;
        }
        out.push({ name: rest, isFile: true, mtimeMs: entry.mtimeMs, size: Buffer.byteLength(entry.data) });
      }
      return out;
    },
    join: (...parts) => norm(parts.join('/')),
  };
  return {
    io,
    files,
    clock,
    put(target, data, mtimeMs) {
      files.set(norm(target), { data, mtimeMs: mtimeMs ?? clock.value });
    },
    read(target) {
      return files.get(norm(target))?.data;
    },
  };
}

/** 构建测试快照 */
function makeSnapshot(root = '/ws', options = walkOptions(), savedAt = 10_000): WorkspaceIndexSnapshot {
  return buildWorkspaceIndexSnapshot({
    root,
    options,
    entries: ENTRIES,
    rootMtimeMs: 999,
    truncated: false,
    now: savedAt,
  });
}

/** 创建存储 + 内存文件系统 */
function makeStore(maxWarmAgeMs?: number): {
  store: ReturnType<typeof createWorkspaceIndexSnapshotStore>;
  fs: MemoryFs;
} {
  const fs = createMemoryFs();
  const store = createWorkspaceIndexSnapshotStore({
    dir: '/snap',
    io: fs.io,
    now: () => fs.clock.value,
    maxWarmAgeMs,
  });
  return { store, fs };
}

describe('快照存储 round-trip', () => {
  it('保存后可 warm 加载，条目与截断标记一致', async () => {
    const { store } = makeStore();
    const snapshot = makeSnapshot();
    expect(await store.save(snapshot)).toBe(true);

    const result = await store.load({ root: '/ws', options: walkOptions(), rootMtimeMs: 999 });
    expect(result.status).toBe('warm');
    expect(result.snapshot?.entries).toEqual(snapshot.entries);
    expect(result.snapshot?.truncated).toBe(false);
  });

  it('文件名不含明文绝对路径，且不残留临时文件', async () => {
    const { store, fs } = makeStore();
    await store.save(makeSnapshot('/very/secret/workspace'));
    const names = [...fs.files.keys()];
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^\/snap\/wi-[a-f0-9]+-[a-f0-9]+\.json$/);
    expect(names[0]).not.toContain('secret');
    expect(names[0]).not.toContain('.tmp-');
  });

  it('盘符根大小写折叠后共享同一快照文件，可按不同大小写加载与删除', async () => {
    const { store, fs } = makeStore();
    const snapshot = buildWorkspaceIndexSnapshot({
      root: 'C:\\Work\\WS\\',
      options: walkOptions(),
      entries: ENTRIES,
      rootMtimeMs: 999,
      truncated: false,
      now: 10_000,
    });
    expect(await store.save(snapshot)).toBe(true);
    expect(fs.files.size).toBe(1);

    expect((await store.load({ root: 'c:/work/ws', options: walkOptions(), rootMtimeMs: 999 })).status).toBe('warm');
    await store.removeRoot('c:\\work\\ws');
    expect((await store.load({ root: 'C:/Work/WS', options: walkOptions(), rootMtimeMs: 999 })).status).toBe('missing');
  });

  it('同根不同遍历选项互不覆盖', async () => {
    const { store } = makeStore();
    await store.save(makeSnapshot('/ws', walkOptions({ order: 'path' })));
    await store.save(makeSnapshot('/ws', walkOptions({ order: 'unordered' })));

    expect((await store.load({ root: '/ws', options: walkOptions({ order: 'path' }), rootMtimeMs: 999 })).status).toBe(
      'warm',
    );
    expect(
      (await store.load({ root: '/ws', options: walkOptions({ order: 'unordered' }), rootMtimeMs: 999 })).status,
    ).toBe('warm');
    expect(
      (await store.load({ root: '/ws', options: walkOptions({ order: 'path', detail: 'full' }), rootMtimeMs: 999 }))
        .status,
    ).toBe('missing');
  });
});

describe('快照损坏与失效回退', () => {
  it('损坏文件返回 corrupt 并删除', async () => {
    const { store, fs } = makeStore();
    await store.save(makeSnapshot());
    const [file] = [...fs.files.keys()];
    fs.put(file!, '{broken');
    expect((await store.load({ root: '/ws', options: walkOptions(), rootMtimeMs: 999 })).status).toBe('corrupt');
    expect(fs.files.size).toBe(0);
  });

  it('根 mtime 变化返回 mismatch 并删除', async () => {
    const { store, fs } = makeStore();
    await store.save(makeSnapshot());
    expect((await store.load({ root: '/ws', options: walkOptions(), rootMtimeMs: 1000 })).status).toBe('mismatch');
    expect(fs.files.size).toBe(0);
  });

  it('选项指纹不同视为未命中（按独立文件隔离）', async () => {
    const { store } = makeStore();
    await store.save(makeSnapshot('/ws', walkOptions({ gitignoreSignature: 'v1' })));
    const result = await store.load({
      root: '/ws',
      options: walkOptions({ gitignoreSignature: 'v2' }),
      rootMtimeMs: 999,
    });
    expect(result.status).toBe('missing');
  });

  it('超过最大年龄返回 stale 并删除', async () => {
    const { store, fs } = makeStore(1000);
    await store.save(makeSnapshot('/ws', walkOptions(), 10_000));
    fs.clock.value = 12_000;
    expect((await store.load({ root: '/ws', options: walkOptions(), rootMtimeMs: 999 })).status).toBe('stale');
    expect(fs.files.size).toBe(0);
  });

  it('条目超上限不落盘', async () => {
    const { store, fs } = makeStore();
    const many: CollectedEntry[] = Array.from({ length: MAX_SNAPSHOT_ENTRIES + 1 }, (_, index) => ({
      rel: `f-${index}.ts`,
      type: 'file',
    }));
    const snapshot = buildWorkspaceIndexSnapshot({
      root: '/ws',
      options: walkOptions(),
      entries: many,
      rootMtimeMs: 1,
      truncated: false,
      now: 1,
    });
    // info 构建侧已截断到上限，这里直接伪造超限以验证存储侧守卫
    const oversized: WorkspaceIndexSnapshot = {
      ...snapshot,
      entries: [...snapshot.entries, { rel: 'extra.ts', type: 'file' }],
    };
    expect(await store.save(oversized)).toBe(false);
    expect(fs.files.size).toBe(0);
  });
});

describe('快照清理', () => {
  it('remove 只删除指定根/选项，不动其他根', async () => {
    const { store } = makeStore();
    await store.save(makeSnapshot('/ws-a'));
    await store.save(makeSnapshot('/ws-b'));
    await store.remove('/ws-a', walkOptions());
    expect((await store.load({ root: '/ws-a', options: walkOptions(), rootMtimeMs: 999 })).status).toBe('missing');
    expect((await store.load({ root: '/ws-b', options: walkOptions(), rootMtimeMs: 999 })).status).toBe('warm');
  });

  it('removeRoot 删除该根全部选项快照', async () => {
    const { store } = makeStore();
    await store.save(makeSnapshot('/ws', walkOptions({ order: 'path' })));
    await store.save(makeSnapshot('/ws', walkOptions({ order: 'unordered' })));
    await store.save(makeSnapshot('/other'));
    await store.removeRoot('/ws');
    expect((await store.load({ root: '/ws', options: walkOptions({ order: 'path' }), rootMtimeMs: 999 })).status).toBe(
      'missing',
    );
    expect((await store.load({ root: '/other', options: walkOptions(), rootMtimeMs: 999 })).status).toBe('warm');
  });

  it('clear 清空全部快照', async () => {
    const { store, fs } = makeStore();
    await store.save(makeSnapshot('/ws-a'));
    await store.save(makeSnapshot('/ws-b'));
    await store.clear();
    expect(fs.files.size).toBe(0);
  });

  it('prune 清理超龄快照、残留临时文件并限制保留数量', async () => {
    const { store, fs } = makeStore();
    await store.save(makeSnapshot('/old-root'));
    const oldFile = [...fs.files.keys()][0]!;
    // info 把快照 mtime 拨到 15 天前，触发超龄清理
    fs.put(oldFile, fs.read(oldFile)!, 1);
    fs.put('/snap/wi-deadbeef.tmp-1-1', 'junk', 1);
    fs.clock.value = 15 * 24 * 60 * 60 * 1000;

    await store.prune();

    expect(fs.files.has(oldFile)).toBe(false);
    expect(fs.files.has('/snap/wi-deadbeef.tmp-1-1')).toBe(false);
  });

  it('prune 保留数量有界（按 mtime 淘汰最旧）', async () => {
    const { store, fs } = makeStore();
    for (let index = 0; index < 40; index += 1) {
      fs.clock.value = 10_000 + index;
      await store.save(makeSnapshot(`/ws-${index}`));
    }
    expect(fs.files.size).toBe(40);
    fs.clock.value = 20_000;
    await store.prune();
    expect(fs.files.size).toBeLessThanOrEqual(32);
    // info 最早写入的根被优先淘汰
    expect(fs.files.size).toBe(32);
  });
});
