/**
 * workspaceSearchIndexPersistence 测试：倒排索引快照 round-trip、指纹失效、损坏重建、
 * 有界 prune、路径脱敏与索引适配层持久化接入。
 */
import { prepareQuery } from '../fuzzyFileSearchCore';
import {
  SEARCH_INDEX_SNAPSHOT_VERSION,
  createWorkspaceSearchIndex,
  resolveWorkspaceSearchIndexOptions,
  type WorkspaceSearchIndex,
  type WorkspaceSearchIndexSnapshot,
} from '../workspaceSearchIndexCore';
import {
  computeSearchIndexFileFingerprint,
  computeSearchIndexOptionsHash,
  createWorkspaceSearchIndexStore,
  type SearchIndexStoreDirEntry,
  type SearchIndexStoreIo,
  type WorkspaceSearchIndexStore,
} from '../workspaceSearchIndexStore';
import {
  getWorkspaceSearchIndexDiagnostics,
  invalidateWorkspaceFileSearchIndex,
  narrowWorkspaceFileSearchCandidates,
  setWorkspaceSearchIndexStoreForTest,
  warmWorkspaceSearchIndex,
} from '../workspaceIndexAdapter';

/** 测试文件清单（含嵌套与根级文件） */
const SAMPLE_FILES = [
  'src/a/workspaceFile.ts',
  'src/a/other.ts',
  'src/b/workspaceIndex.ts',
  'README.md',
  'src/a/fileSystemUtilCore.ts',
];

/** 默认解析选项（与适配层一致，避免环境变量干扰指纹） */
const RESOLVED_OPTIONS = resolveWorkspaceSearchIndexOptions();

/** 内存文件系统（记录内容与 mtime，供 IO 注入） */
interface MemoryFs {
  /** 注入的 IO */
  io: SearchIndexStoreIo;
  /** 文件名 → 内容 + mtime */
  files: Map<string, { data: string; mtimeMs: number }>;
  /** 可控时钟 */
  clock: { value: number };
  /** 直接写入文件 */
  put(target: string, data: string, mtimeMs?: number): void;
  /** 读取文件内容 */
  read(target: string): string | undefined;
}

/** 路径归一（正斜杠、折叠重复分隔符、去尾斜杠） */
function norm(target: string): string {
  return target.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
}

/** 创建内存文件系统 */
function createMemoryFs(): MemoryFs {
  const files = new Map<string, { data: string; mtimeMs: number }>();
  const clock = { value: 10_000 };
  const io: SearchIndexStoreIo = {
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
      const out: SearchIndexStoreDirEntry[] = [];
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

/** 创建测试存储 */
function makeStore(options: { maxBytes?: number; maxEntries?: number; maxAgeMs?: number } = {}): {
  store: WorkspaceSearchIndexStore;
  fs: MemoryFs;
} {
  const fs = createMemoryFs();
  const store = createWorkspaceSearchIndexStore({
    dir: '/si',
    io: fs.io,
    now: () => fs.clock.value,
    debounceMs: 0,
    ...options,
  });
  return { store, fs };
}

/** 构建已同步的倒排索引 */
function buildIndex(files: readonly string[] = SAMPLE_FILES): WorkspaceSearchIndex {
  const index = createWorkspaceSearchIndex();
  index.sync(files);
  return index;
}

/** 对索引执行查询并返回候选集合 */
function narrowSet(index: WorkspaceSearchIndex, query: string): Set<string> {
  return new Set(index.narrow(prepareQuery(query)).paths ?? []);
}

/** 候选路径排序后比较（避免依赖位图顺序） */
function sortedCandidates(index: WorkspaceSearchIndex, query: string): string[] {
  return [...narrowSet(index, query)].sort();
}

describe('倒排索引快照 round-trip', () => {
  it('导出快照可恢复到新索引且查询候选一致', () => {
    const index = buildIndex();
    const snapshot = index.snapshot();
    expect(snapshot).not.toBeNull();
    expect(snapshot?.version).toBe(SEARCH_INDEX_SNAPSHOT_VERSION);

    const restored = createWorkspaceSearchIndex();
    expect(restored.restore(snapshot as WorkspaceSearchIndexSnapshot)).toBe(true);
    expect(restored.size()).toBe(SAMPLE_FILES.length);
    expect(restored.degraded()).toBe(false);
    expect(sortedCandidates(restored, 'worksp')).toEqual(sortedCandidates(index, 'worksp'));
    expect(sortedCandidates(restored, 'filesystem')).toEqual(sortedCandidates(index, 'filesystem'));
  });

  it('恢复后同清单同步视为无变化，新增文件仍可增量生效', () => {
    const index = buildIndex();
    const snapshot = index.snapshot() as WorkspaceSearchIndexSnapshot;
    const restored = createWorkspaceSearchIndex();
    restored.restore(snapshot);

    const changedSame = restored.sync(SAMPLE_FILES);
    expect(changedSame).toBe(false);

    const next = [...SAMPLE_FILES, 'src/c/workspaceExtra.ts'];
    expect(restored.sync(next)).toBe(true);
    expect(sortedCandidates(restored, 'workspaceextra')).toContain('src/c/workspaceExtra.ts');
  });

  it('删除产生空洞后导出快照仍保持位图与路径一致', () => {
    const index = createWorkspaceSearchIndex();
    index.sync(SAMPLE_FILES);
    const next = SAMPLE_FILES.filter((file) => file !== 'src/a/other.ts');
    index.sync(next);
    const snapshot = index.snapshot() as WorkspaceSearchIndexSnapshot;
    expect(snapshot.paths.length).toBe(next.length);

    const restored = createWorkspaceSearchIndex();
    expect(restored.restore(snapshot)).toBe(true);
    expect(sortedCandidates(restored, 'worksp')).toEqual(sortedCandidates(index, 'worksp'));
  });

  it('降级索引不导出快照', () => {
    const index = createWorkspaceSearchIndex({ maxFiles: 2 });
    index.sync(['a.ts', 'b.ts', 'c.ts']);
    expect(index.degraded()).toBe(true);
    expect(index.snapshot()).toBeNull();
  });
});

describe('快照恢复校验（损坏即拒绝）', () => {
  it('版本/规模/位图长度/文档频率不一致均拒绝且不污染索引', () => {
    const index = buildIndex();
    const snapshot = index.snapshot() as WorkspaceSearchIndexSnapshot;

    const wrongVersion: WorkspaceSearchIndexSnapshot = { ...snapshot, version: 999 };
    const wrongMaxFiles: WorkspaceSearchIndexSnapshot = { ...snapshot, maxFiles: snapshot.maxFiles + 1 };
    const wrongBitLength: WorkspaceSearchIndexSnapshot = {
      ...snapshot,
      postings: { ...snapshot.postings, a: new Uint32Array(1) },
    };
    const wrongDocFreq: WorkspaceSearchIndexSnapshot = {
      ...snapshot,
      docFreq: { ...snapshot.docFreq, a: (snapshot.docFreq.a ?? 0) + 1 },
    };
    const missingPathBit: WorkspaceSearchIndexSnapshot = {
      ...snapshot,
      paths: snapshot.paths.slice(1),
    };

    for (const candidate of [wrongVersion, wrongMaxFiles, wrongBitLength, wrongDocFreq, missingPathBit]) {
      const restored = createWorkspaceSearchIndex();
      expect(restored.restore(candidate)).toBe(false);
      expect(restored.size()).toBe(0);
      expect(restored.degraded()).toBe(false);
    }
  });
});

describe('持久化存储 round-trip 与指纹', () => {
  it('保存后按相同指纹 warm 加载，内容与快照一致', async () => {
    const { store } = makeStore();
    const index = buildIndex();
    const snapshot = index.snapshot() as WorkspaceSearchIndexSnapshot;
    const optionsHash = computeSearchIndexOptionsHash(RESOLVED_OPTIONS);
    const fingerprint = computeSearchIndexFileFingerprint(SAMPLE_FILES);

    expect(await store.save({ root: '/ws/root', optionsHash, fingerprint, snapshot })).toBe(true);
    const result = await store.load({ root: '/ws/root', optionsHash, fingerprint });
    expect(result.status).toBe('warm');
    expect(result.snapshot?.paths).toEqual(SAMPLE_FILES);
    expect(result.snapshot?.version).toBe(SEARCH_INDEX_SNAPSHOT_VERSION);

    const restored = createWorkspaceSearchIndex();
    expect(restored.restore(result.snapshot as WorkspaceSearchIndexSnapshot)).toBe(true);
    expect(sortedCandidates(restored, 'worksp')).toEqual(sortedCandidates(index, 'worksp'));
  });

  it('文件清单指纹不符判定失效并删除快照', async () => {
    const { store, fs } = makeStore();
    const index = buildIndex();
    const optionsHash = computeSearchIndexOptionsHash(RESOLVED_OPTIONS);
    const fingerprint = computeSearchIndexFileFingerprint(SAMPLE_FILES);
    await store.save({ root: '/ws/root', optionsHash, fingerprint, snapshot: index.snapshot() as WorkspaceSearchIndexSnapshot });

    const changedFingerprint = computeSearchIndexFileFingerprint([...SAMPLE_FILES, 'src/new.ts']);
    const result = await store.load({ root: '/ws/root', optionsHash, fingerprint: changedFingerprint });
    expect(result.status).toBe('mismatch');
    expect(result.snapshot).toBeUndefined();
    expect([...fs.files.keys()].some((name) => name.includes('si-'))).toBe(false);
  });

  it('选项指纹变化时不命中旧快照（按新文件名查找落空）', async () => {
    const { store } = makeStore();
    const index = buildIndex();
    const optionsHash = computeSearchIndexOptionsHash(RESOLVED_OPTIONS);
    const otherOptionsHash = computeSearchIndexOptionsHash({ ...RESOLVED_OPTIONS, maxFiles: RESOLVED_OPTIONS.maxFiles + 1 });
    const fingerprint = computeSearchIndexFileFingerprint(SAMPLE_FILES);
    await store.save({ root: '/ws/root', optionsHash, fingerprint, snapshot: index.snapshot() as WorkspaceSearchIndexSnapshot });

    const result = await store.load({ root: '/ws/root', optionsHash: otherOptionsHash, fingerprint });
    expect(result.status).toBe('missing');
    expect(result.snapshot).toBeUndefined();
  });
});

describe('损坏重建与老化清理', () => {
  it('损坏快照判定 corrupt 并删除，随后可重新保存', async () => {
    const { store, fs } = makeStore();
    const optionsHash = computeSearchIndexOptionsHash(RESOLVED_OPTIONS);
    const fingerprint = computeSearchIndexFileFingerprint(SAMPLE_FILES);
    // info 先保存以确定文件名，再用乱码覆盖
    await store.save({ root: '/ws/root', optionsHash, fingerprint, snapshot: buildIndex().snapshot() as WorkspaceSearchIndexSnapshot });
    const name = [...fs.files.keys()].find((item) => item.includes('si-'));
    expect(name).toBeDefined();
    fs.put(name as string, '{broken-json');

    const result = await store.load({ root: '/ws/root', optionsHash, fingerprint });
    expect(result.status).toBe('corrupt');
    expect([...fs.files.keys()].some((key) => key.includes('si-'))).toBe(false);

    expect(await store.save({ root: '/ws/root', optionsHash, fingerprint, snapshot: buildIndex().snapshot() as WorkspaceSearchIndexSnapshot })).toBe(true);
    expect((await store.load({ root: '/ws/root', optionsHash, fingerprint })).status).toBe('warm');
  });

  it('超过最大年龄的快照在加载与 prune 时删除', async () => {
    const { store, fs } = makeStore({ maxAgeMs: 1000 });
    const optionsHash = computeSearchIndexOptionsHash(RESOLVED_OPTIONS);
    const fingerprint = computeSearchIndexFileFingerprint(SAMPLE_FILES);
    await store.save({ root: '/ws/root', optionsHash, fingerprint, snapshot: buildIndex().snapshot() as WorkspaceSearchIndexSnapshot });

    fs.clock.value += 2000;
    expect((await store.load({ root: '/ws/root', optionsHash, fingerprint })).status).toBe('stale');
    expect([...fs.files.keys()].some((key) => key.includes('si-'))).toBe(false);
  });
});

describe('有界 prune', () => {
  it('条目数超限时仅保留最新上限数量', async () => {
    const { store, fs } = makeStore({ maxEntries: 2 });
    const optionsHash = computeSearchIndexOptionsHash(RESOLVED_OPTIONS);
    const snapshot = buildIndex().snapshot() as WorkspaceSearchIndexSnapshot;
    for (let i = 0; i < 4; i += 1) {
      fs.clock.value += 10;
      const files = [`root${i}/a.ts`];
      await store.save({
        root: `/ws/root${i}`,
        optionsHash,
        fingerprint: computeSearchIndexFileFingerprint(files),
        snapshot,
      });
    }
    await store.prune();
    const kept = [...fs.files.keys()].filter((key) => key.includes('si-'));
    expect(kept.length).toBe(2);
  });

  it('超过字节上限的快照写入被拒绝', async () => {
    const { store } = makeStore({ maxBytes: 128 });
    const optionsHash = computeSearchIndexOptionsHash(RESOLVED_OPTIONS);
    const fingerprint = computeSearchIndexFileFingerprint(SAMPLE_FILES);
    const saved = await store.save({
      root: '/ws/root',
      optionsHash,
      fingerprint,
      snapshot: buildIndex().snapshot() as WorkspaceSearchIndexSnapshot,
    });
    expect(saved).toBe(false);
  });

  it('prune 删除超大文件与残留临时文件', async () => {
    const { store, fs } = makeStore({ maxBytes: 1024 });
    fs.put('/si/si-big.json', 'x'.repeat(4096));
    fs.put('/si/si-old.json.tmp-1', 'temp', 0);
    fs.clock.value += 2 * 60 * 60 * 1000;
    await store.prune();
    expect(fs.files.size).toBe(0);
  });
});

describe('路径脱敏', () => {
  it('文件名与内容均不含明文绝对根路径', async () => {
    const { store, fs } = makeStore();
    const root = 'C:/Users/secret/MyWorkspace';
    const optionsHash = computeSearchIndexOptionsHash(RESOLVED_OPTIONS);
    const fingerprint = computeSearchIndexFileFingerprint(SAMPLE_FILES);
    await store.save({ root, optionsHash, fingerprint, snapshot: buildIndex().snapshot() as WorkspaceSearchIndexSnapshot });

    const names = [...fs.files.keys()];
    expect(names.length).toBe(1);
    expect(names[0]).not.toContain('secret');
    expect(names[0]).not.toContain('MyWorkspace');
    const content = fs.read(names[0]) ?? '';
    expect(content).not.toContain('C:/Users/secret');
    expect(content).not.toContain('MyWorkspace');
    expect(content).toContain('src/a/workspaceFile.ts');
  });
});

describe('异步合并写入', () => {
  it('同一根多次调度仅保留最后一次内容，flush 后单文件', async () => {
    const { store, fs } = makeStore();
    const optionsHash = computeSearchIndexOptionsHash(RESOLVED_OPTIONS);
    const first = computeSearchIndexFileFingerprint(SAMPLE_FILES);
    const second = computeSearchIndexFileFingerprint([...SAMPLE_FILES, 'src/z.ts']);

    store.scheduleSave({
      root: '/ws/root',
      optionsHash,
      fingerprint: () => first,
      snapshot: () => buildIndex().snapshot(),
    });
    store.scheduleSave({
      root: '/ws/root',
      optionsHash,
      fingerprint: () => second,
      snapshot: () => buildIndex([...SAMPLE_FILES, 'src/z.ts']).snapshot(),
    });
    await store.flush();

    const files = [...fs.files.keys()].filter((key) => key.includes('si-'));
    expect(files.length).toBe(1);
    const result = await store.load({ root: '/ws/root', optionsHash, fingerprint: second });
    expect(result.status).toBe('warm');
    expect(result.snapshot?.paths).toContain('src/z.ts');
  });
});

describe('搜索索引适配层持久化接入', () => {
  const root = 'C:/__p9h77__/search-persist-root';

  afterEach(() => {
    setWorkspaceSearchIndexStoreForTest(null);
    invalidateWorkspaceFileSearchIndex(root);
  });

  it('查询构建索引后异步落盘，内存失效后可 warm 恢复', async () => {
    const { store, fs } = makeStore();
    setWorkspaceSearchIndexStoreForTest(store);

    const first = narrowWorkspaceFileSearchCandidates(root, SAMPLE_FILES, prepareQuery('worksp'));
    expect(first.candidates).toEqual(['src/a/workspaceFile.ts', 'src/b/workspaceIndex.ts']);
    await store.flush();
    expect([...fs.files.keys()].some((key) => key.includes('si-'))).toBe(true);

    invalidateWorkspaceFileSearchIndex(root);
    expect(getWorkspaceSearchIndexDiagnostics(root)).toBeNull();

    const savedName = [...fs.files.keys()].find((key) => key.includes('si-')) as string;
    const savedMtime = fs.files.get(savedName)?.mtimeMs;
    fs.clock.value += 5;

    await warmWorkspaceSearchIndex(root, SAMPLE_FILES);
    expect(getWorkspaceSearchIndexDiagnostics(root)?.size).toBe(SAMPLE_FILES.length);

    const second = narrowWorkspaceFileSearchCandidates(root, SAMPLE_FILES, prepareQuery('worksp'));
    expect(second.candidates).toEqual(first.candidates);
    await store.flush();
    // info 预热命中后查询无需重建，不应产生重复落盘
    expect(fs.files.get(savedName)?.mtimeMs).toBe(savedMtime);
  });

  it('清单变化后 warm 不命中旧快照，查询结果仍与全量一致', async () => {
    const { store } = makeStore();
    setWorkspaceSearchIndexStoreForTest(store);
    narrowWorkspaceFileSearchCandidates(root, SAMPLE_FILES, prepareQuery('worksp'));
    await store.flush();

    invalidateWorkspaceFileSearchIndex(root);
    const changed = [...SAMPLE_FILES, 'src/c/workspaceNew.ts'];
    await warmWorkspaceSearchIndex(root, changed);
    // info 旧快照指纹不符，warm 不恢复；查询时内存构建仍返回完整候选
    expect(getWorkspaceSearchIndexDiagnostics(root)).toBeNull();
    const result = narrowWorkspaceFileSearchCandidates(root, changed, prepareQuery('workspacenew'));
    // info 倒排只保证候选为真实命中超集，最终排序/过滤由评分层负责
    expect(result.candidates).toContain('src/c/workspaceNew.ts');
    expect(result.candidates).not.toContain('src/a/other.ts');
    await store.flush();
    expect(getWorkspaceSearchIndexDiagnostics(root)?.size).toBe(changed.length);
  });
});
