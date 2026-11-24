/**
 * 符号索引增量测试：单文件增量、删除/重命名清理、指纹失效、失败回退、
 * 索引有界、查询缓存失效与真实查询路径接入。
 */

import {
  collectSymbolsFromIndex,
  createSymbolIndexStore,
  type SymbolFileEntry,
  type SymbolFileStat,
} from '../chat/symbolIndexCore';
import {
  canSampleReuseSymbolEntry,
  buildSymbolFileEntry,
  canReuseSymbolEntry,
  computeSymbolContentFingerprint,
  computeSymbolSampleFingerprint,
  resolveSymbolFingerprintMode,
  resolveSymbolSamplingPolicy,
  syncSymbolIndex,
  type SymbolSampleContent,
  type SymbolSamplingPolicy,
} from '../chat/symbolIndexIncrementalCore';
import { createSymbolSearchRuntime } from '../../../nodeServer/server/ideAsync/workspaceSymbolSearchCore';

/** 测试工作区根 */
const ROOT = 'C:/fake-root';

/** 假文件记录 */
type FakeFile = { content: string; mtimeMs: number };

/** 内存工作区（IO 注入，无真实文件系统） */
function createFakeWorkspace() {
  const files = new Map<string, FakeFile>();
  /** 按根剥离绝对路径为相对路径 */
  const toRel = (absPath: string): string => absPath.slice(ROOT.length + 1);
  /** 读取记录或抛错模拟 ENOENT */
  const requireFile = (absPath: string): FakeFile => {
    const file = files.get(toRel(absPath));
    if (!file) {
      throw new Error(`ENOENT:${absPath}`);
    }
    return file;
  };
  return {
    files,
    /** 写入/覆盖文件（内容 + mtime） */
    write(rel: string, content: string, mtimeMs: number): void {
      files.set(rel, { content, mtimeMs });
    },
    /** 删除文件 */
    remove(rel: string): void {
      files.delete(rel);
    },
    /** 当前文件相对路径（路径序） */
    list(): string[] {
      return [...files.keys()].sort();
    },
    deps: {
      /** 列文件 */
      listFiles: async (): Promise<string[]> => [...files.keys()].sort(),
      /** 读 stat 指纹 */
      stat: async (absPath: string): Promise<SymbolFileStat> => {
        const file = requireFile(absPath);
        return { mtimeMs: file.mtimeMs, size: Buffer.byteLength(file.content) };
      },
      /** 读文本内容 */
      readFile: async (absPath: string): Promise<string> => requireFile(absPath).content,
      /** 拼绝对路径 */
      join: (root: string, rel: string): string => `${root}/${rel}`,
    },
  };
}

/** 工作区 IO 适配为符号索引 IO */
function toSymbolIo(ws: ReturnType<typeof createFakeWorkspace>) {
  return { stat: ws.deps.stat, readFile: ws.deps.readFile, join: ws.deps.join };
}

/** 按字节切片模拟真实短读采样（头部 + 尾部） */
function sampleOf(
  ws: ReturnType<typeof createFakeWorkspace>,
  absPath: string,
  options: { headBytes: number; tailBytes: number },
): SymbolSampleContent {
  const content = ws.files.get(absPath.slice(ROOT.length + 1))?.content ?? '';
  const buffer = Buffer.from(content, 'utf8');
  const headLength = Math.min(options.headBytes, buffer.length);
  const tailLength = Math.min(options.tailBytes, buffer.length);
  return {
    head: buffer.subarray(0, headLength).toString('utf8'),
    tail: buffer.subarray(buffer.length - tailLength).toString('utf8'),
  };
}

/** 构造带读取计数的符号索引 IO（区分全量读与短读采样） */
function createCountingIo(ws: ReturnType<typeof createFakeWorkspace>) {
  const base = toSymbolIo(ws);
  const reads = { full: 0, sample: 0 };
  return {
    reads,
    io: {
      ...base,
      /** 记录全量读取次数 */
      readFile: async (absPath: string): Promise<string> => {
        reads.full += 1;
        return base.readFile(absPath);
      },
      /** 记录采样读取次数并返回短读内容 */
      readSample: async (
        absPath: string,
        options: { headBytes: number; tailBytes: number },
      ): Promise<SymbolSampleContent> => {
        reads.sample += 1;
        return sampleOf(ws, absPath, options);
      },
    },
  };
}

describe('symbolIndexCore 指纹与条目构建', () => {
  it('内容指纹稳定且可区分不同内容', () => {
    const a = 'export function alpha() {}';
    expect(computeSymbolContentFingerprint(a)).toBe(computeSymbolContentFingerprint(a));
    expect(computeSymbolContentFingerprint(a)).not.toBe(computeSymbolContentFingerprint(`${a} `));
  });

  it('mtime+size 未变且带指纹才可复用', () => {
    const stat: SymbolFileStat = { mtimeMs: 10, size: 5 };
    const entry: SymbolFileEntry = { mtimeMs: 10, size: 5, fingerprint: 'x', symbols: [] };
    expect(canReuseSymbolEntry(entry, stat)).toBe(true);
    expect(canReuseSymbolEntry({ ...entry, mtimeMs: 11 }, stat)).toBe(false);
    expect(canReuseSymbolEntry({ mtimeMs: 10, symbols: [] }, stat)).toBe(false);
  });

  it('内容指纹一致时复用旧符号，仅刷新 mtime/size', () => {
    const content = 'export function alpha() {}';
    const previous: SymbolFileEntry = {
      mtimeMs: 1,
      size: 1,
      fingerprint: computeSymbolContentFingerprint(content),
      symbols: [{ name: 'alpha', path: 'a.ts', line: 1, kind: 'function' }],
    };
    const built = buildSymbolFileEntry({
      relPath: 'a.ts',
      content,
      stat: { mtimeMs: 99, size: 12 },
      previous,
    });
    expect(built.recomputed).toBe(false);
    expect(built.entry.mtimeMs).toBe(99);
    expect(built.entry.symbols).toBe(previous.symbols);
  });
});

describe('syncSymbolIndex 增量维护', () => {
  it('单文件变化只重算该文件，未变文件直接复用', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    ws.write('b.ts', 'export function beta() {}', 1000);
    const store = createSymbolIndexStore();
    const io = toSymbolIo(ws);
    const first = await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io, concurrency: 2 });
    expect(first.reindexed).toBe(2);
    expect(first.reused).toBe(0);
    const second = await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io, concurrency: 2 });
    expect(second.reindexed).toBe(0);
    expect(second.reused).toBe(2);
    expect(second.changed).toBe(false);
    ws.write('a.ts', 'export function gamma() {}', 2000);
    const third = await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io, concurrency: 2 });
    expect(third.reindexed).toBe(1);
    expect(third.reused).toBe(1);
    expect(third.changed).toBe(true);
    const names = collectSymbolsFromIndex(store.get(ROOT), ws.list()).map((s) => s.name);
    expect(names).toContain('gamma');
    expect(names).not.toContain('alpha');
  });

  it('删除与重命名清理旧符号', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    ws.write('b.ts', 'export function beta() {}', 1000);
    const store = createSymbolIndexStore();
    const io = toSymbolIo(ws);
    await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io });
    ws.remove('a.ts');
    const afterDelete = await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io });
    expect(afterDelete.removed).toBe(1);
    expect(store.get(ROOT)?.has('a.ts')).toBe(false);
    // info 重命名：旧名删除 + 新名重算
    ws.write('c.ts', 'export function gamma() {}', 1500);
    const afterRename = await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io });
    expect(afterRename.removed).toBe(0);
    expect(afterRename.reindexed).toBe(1);
    expect(store.get(ROOT)?.has('c.ts')).toBe(true);
    const names = collectSymbolsFromIndex(store.get(ROOT), ws.list()).map((s) => s.name);
    expect(names).toEqual(['beta', 'gamma']);
  });

  it('mtime 抖动但内容一致时仅刷新条目不重算符号', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    const store = createSymbolIndexStore();
    const io = toSymbolIo(ws);
    await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io });
    const before = store.get(ROOT)?.get('a.ts');
    ws.write('a.ts', 'export function alpha() {}', 2000);
    const result = await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io });
    expect(result.reindexed).toBe(0);
    expect(result.refreshed).toBe(1);
    expect(result.changed).toBe(true);
    const after = store.get(ROOT)?.get('a.ts');
    expect(after?.mtimeMs).toBe(2000);
    expect(after?.symbols).toBe(before?.symbols);
  });

  it('损坏索引回退全量重建', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    ws.write('b.ts', 'export function beta() {}', 1000);
    const store = createSymbolIndexStore();
    const corrupt = { mtimeMs: 1, symbols: null } as unknown as SymbolFileEntry;
    store.set(ROOT, 'a.ts', corrupt);
    const result = await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io: toSymbolIo(ws) });
    expect(result.rebuilt).toBe(true);
    expect(result.reindexed).toBe(2);
    const names = collectSymbolsFromIndex(store.get(ROOT), ws.list()).map((s) => s.name);
    expect(names).toEqual(['alpha', 'beta']);
  });

  it('单文件读取失败丢弃旧条目，不返回过期符号', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    const store = createSymbolIndexStore();
    const io = toSymbolIo(ws);
    await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io });
    expect(store.get(ROOT)?.has('a.ts')).toBe(true);
    const failingIo = {
      ...io,
      readFile: async (): Promise<string> => {
        throw new Error('EACCES');
      },
    };
    const result = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io: { ...failingIo, stat: async () => ({ mtimeMs: 9999, size: 1 }) },
    });
    expect(result.removed).toBe(1);
    expect(store.get(ROOT)?.has('a.ts')).toBeFalsy();
    expect(collectSymbolsFromIndex(store.get(ROOT), ws.list())).toEqual([]);
  });
});

describe('symbolIndexIncrementalCore 内容一致性与容量边界', () => {
  it('mtime 与 size 均相同但内容变化时重算符号', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    const store = createSymbolIndexStore();
    const io = toSymbolIo(ws);
    await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io });
    // info 同名长度替换：size 与 mtime 完全不变，仅内容不同
    ws.write('a.ts', 'export function omega() {}', 1000);
    const result = await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io });
    expect(result.reindexed).toBe(1);
    expect(result.reused).toBe(0);
    const names = collectSymbolsFromIndex(store.get(ROOT), ws.list()).map((s) => s.name);
    expect(names).toContain('omega');
    expect(names).not.toContain('alpha');
  });

  it('forceRefresh 强制重算符号（忽略指纹快路径）', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    const store = createSymbolIndexStore();
    const io = toSymbolIo(ws);
    await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io });
    const cached = await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io });
    expect(cached.reused).toBe(1);
    // info 内容完全一致但强制刷新仍重算符号
    const forced = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io,
      forceRefresh: true,
    });
    expect(forced.reindexed).toBe(1);
    expect(forced.reused).toBe(0);
  });

  it('超出可配置文件上限时截断并上报降级信息', async () => {
    const ws = createFakeWorkspace();
    for (let i = 0; i < 5; i += 1) {
      ws.write(`f${i}.ts`, `export function fn${i}() {}`, 1000 + i);
    }
    const store = createSymbolIndexStore({ maxFiles: 2 });
    const result = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io: toSymbolIo(ws),
      maxFiles: 2,
    });
    expect(result.totalFiles).toBe(5);
    expect(result.scanned).toEqual(['f0.ts', 'f1.ts']);
    expect(result.truncated).toBe(true);
    expect(store.size(ROOT)).toBe(2);
  });

  it('未超上限时不标记降级', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    const result = await syncSymbolIndex({
      store: createSymbolIndexStore(),
      root: ROOT,
      files: ws.list(),
      io: toSymbolIo(ws),
    });
    expect(result.totalFiles).toBe(1);
    expect(result.truncated).toBe(false);
    expect(result.scanned).toEqual(['a.ts']);
  });
});

describe('createSymbolSearchRuntime 真实查询路径', () => {
  it('命中排序语义不变（前缀优先，其次名称字典序）', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function loadData() {}', 1);
    ws.write('b.ts', 'export class DataLoader {}', 1);
    ws.write('c.ts', 'export function dataFetch() {}', 1);
    const runtime = createSymbolSearchRuntime(ws.deps);
    const hits = await runtime.search(ROOT, 'data', 2);
    expect(hits.map((h) => h.name)).toEqual(['dataFetch', 'DataLoader']);
  });

  it('索引变更后查询缓存失效并返回最新符号', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    ws.write('b.ts', 'export function beta() {}', 1000);
    const runtime = createSymbolSearchRuntime(ws.deps);
    expect((await runtime.search(ROOT, 'alpha', 10)).map((h) => h.name)).toEqual(['alpha']);
    // info 重复查询命中缓存但结果一致
    expect((await runtime.search(ROOT, 'alpha', 10)).map((h) => h.name)).toEqual(['alpha']);
    ws.write('a.ts', 'export function omega() {}', 2000);
    expect(await runtime.search(ROOT, 'alpha', 10)).toEqual([]);
    expect((await runtime.search(ROOT, 'omega', 10)).map((h) => h.name)).toEqual(['omega']);
    ws.remove('b.ts');
    expect(await runtime.search(ROOT, 'beta', 10)).toEqual([]);
  });

  it('空查询与清空能力', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1);
    const runtime = createSymbolSearchRuntime(ws.deps);
    expect(await runtime.search(ROOT, '  ', 10)).toEqual([]);
    await runtime.search(ROOT, 'alpha', 10);
    runtime.clear();
    expect((await runtime.search(ROOT, 'alpha', 10)).map((h) => h.name)).toEqual(['alpha']);
  });

  it('查询缓存返回副本，调用方修改不污染后续查询', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1);
    const runtime = createSymbolSearchRuntime(ws.deps);
    const first = await runtime.search(ROOT, 'alpha', 10);
    // info 原地篡改数组与条目，再次查询应返回未污染的原始结果
    first[0].name = 'hacked';
    first.push({ name: 'ghost', path: 'x.ts', line: 9, kind: 'function' });
    const second = await runtime.search(ROOT, 'alpha', 10);
    expect(second.map((h) => h.name)).toEqual(['alpha']);
  });

  it('超出文件上限时通过 warn 上报降级并只扫描前 N 个文件', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1);
    ws.write('b.ts', 'export function beta() {}', 1);
    ws.write('c.ts', 'export function gamma() {}', 1);
    const warnings: string[] = [];
    const runtime = createSymbolSearchRuntime({
      ...ws.deps,
      maxFiles: 2,
      warn: (message) => warnings.push(message),
    });
    const hits = await runtime.search(ROOT, 'alpha', 10);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('2/3');
    expect(hits.map((h) => h.name)).toEqual(['alpha']);
    expect((await runtime.search(ROOT, 'gamma', 10))).toEqual([]);
  });
});

describe('symbolIndexIncrementalCore 短读采样指纹', () => {
  it('fingerprintMode 默认保守为 full，非法值回退 full', () => {
    expect(resolveSymbolFingerprintMode()).toBe('full');
    expect(resolveSymbolFingerprintMode('bogus')).toBe('full');
    expect(resolveSymbolFingerprintMode('sample')).toBe('sample');
  });

  it('采样指纹包含大小且稳定可区分', () => {
    const base = { head: 'abc', tail: 'xyz', size: 100 };
    expect(computeSymbolSampleFingerprint(base)).toBe(computeSymbolSampleFingerprint(base));
    expect(computeSymbolSampleFingerprint(base)).not.toBe(
      computeSymbolSampleFingerprint({ ...base, size: 101 }),
    );
    expect(computeSymbolSampleFingerprint(base)).not.toBe(
      computeSymbolSampleFingerprint({ ...base, head: 'abd' }),
    );
  });

  it('采样命中时不再读取全量内容即可复用符号', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() { return 1; }', 1000);
    const store = createSymbolIndexStore();
    const { reads, io } = createCountingIo(ws);
    const first = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io,
      fingerprintMode: 'sample',
      sampleMinWorkspaceFiles: 1,
      sampleMinFileBytes: 1,
    });
    expect(first.fingerprint.mode).toBe('sample');
    expect(first.fingerprint.full).toBe(1);
    expect(first.fingerprint.sampled).toBe(0);
    expect(first.fingerprint.recomputed).toBe(1);
    expect(reads.full).toBe(1);
    // info 第二次 stat 与采样均未变：仅短读采样即复用，不读全量
    const second = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io,
      fingerprintMode: 'sample',
      sampleMinWorkspaceFiles: 1,
      sampleMinFileBytes: 1,
    });
    expect(reads.full).toBe(1);
    expect(reads.sample).toBe(1);
    expect(second.fingerprint.sampled).toBe(1);
    expect(second.fingerprint.sampleHit).toBe(1);
    expect(second.fingerprint.full).toBe(0);
    expect(second.fingerprint.recomputed).toBe(0);
    expect(second.reused).toBe(1);
    expect(store.get(ROOT)?.get('a.ts')?.sampleFingerprint).toBeTruthy();
  });

  it('采样冲突时回退全量指纹并重算符号', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    const store = createSymbolIndexStore();
    const { reads, io } = createCountingIo(ws);
    await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io, fingerprintMode: 'sample', sampleMinWorkspaceFiles: 1, sampleMinFileBytes: 1 });
    // info 同长度替换且 mtime 不变：采样冲突，必须回退全量重算
    ws.write('a.ts', 'export function omega() {}', 1000);
    const result = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io,
      fingerprintMode: 'sample',
      sampleMinWorkspaceFiles: 1,
      sampleMinFileBytes: 1,
    });
    expect(result.fingerprint.sampled).toBe(1);
    expect(result.fingerprint.sampleHit).toBe(0);
    expect(result.fingerprint.full).toBe(1);
    expect(result.fingerprint.recomputed).toBe(1);
    expect(reads.full).toBe(2);
    const names = collectSymbolsFromIndex(store.get(ROOT), ws.list()).map((s) => s.name);
    expect(names).toContain('omega');
    expect(names).not.toContain('alpha');
  });

  it('旧条目缺少采样指纹时回退全量而非误判命中', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    const store = createSymbolIndexStore();
    const { io } = createCountingIo(ws);
    // info 先用 full 模式建索引：条目只有全量指纹，没有采样指纹
    await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io, fingerprintMode: 'full' });
    expect(store.get(ROOT)?.get('a.ts')?.sampleFingerprint).toBeUndefined();
    const result = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io,
      fingerprintMode: 'sample',
      sampleMinWorkspaceFiles: 1,
      sampleMinFileBytes: 1,
    });
    expect(result.fingerprint.sampled).toBe(0);
    expect(result.fingerprint.sampleHit).toBe(0);
    expect(result.fingerprint.full).toBe(1);
    expect(result.reused).toBe(1);
    // info 回退全量后补齐采样指纹，供后续短读复用
    expect(store.get(ROOT)?.get('a.ts')?.sampleFingerprint).toBeTruthy();
  });

  it('采样读取失败时回退全量且不丢弃索引条目', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    const store = createSymbolIndexStore();
    const { io } = createCountingIo(ws);
    await syncSymbolIndex({ store, root: ROOT, files: ws.list(), io, fingerprintMode: 'sample', sampleMinWorkspaceFiles: 1, sampleMinFileBytes: 1 });
    const failingSampleIo = {
      ...io,
      /** 模拟短读失败：应回退全量而不是删除条目 */
      readSample: async (): Promise<SymbolSampleContent> => {
        throw new Error('EIO');
      },
    };
    const result = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io: failingSampleIo,
      fingerprintMode: 'sample',
      sampleMinWorkspaceFiles: 1,
      sampleMinFileBytes: 1,
    });
    expect(result.fingerprint.sampled).toBe(0);
    expect(result.fingerprint.full).toBe(1);
    expect(result.removed).toBe(0);
    expect(store.get(ROOT)?.has('a.ts')).toBe(true);
    expect(result.reused).toBe(1);
  });
});

describe('symbolIndexIncrementalCore 采样策略门控', () => {
  /** 构造大工作区（文件数与字节数均达到测试阈值） */
  function seedLargeWorkspace(): ReturnType<typeof createFakeWorkspace> {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() { return 1; }', 1000);
    ws.write('b.ts', 'export class Beta { value = 1; }', 1000);
    ws.write('c.ts', 'export interface Gamma { x: number; }', 1000);
    return ws;
  }

  it('resolveSymbolSamplingPolicy 按模式与工作区规模确定性判定', () => {
    expect(
      resolveSymbolSamplingPolicy({
        fingerprintMode: 'full',
        workspaceFiles: 9999,
        readSampleAvailable: true,
        minWorkspaceFiles: 10,
      }).reason,
    ).toBe('mode-full');
    expect(
      resolveSymbolSamplingPolicy({
        fingerprintMode: 'sample',
        workspaceFiles: 3,
        readSampleAvailable: true,
        minWorkspaceFiles: 10,
      }).reason,
    ).toBe('small-workspace');
    expect(
      resolveSymbolSamplingPolicy({
        fingerprintMode: 'sample',
        workspaceFiles: 3,
        readSampleAvailable: false,
        minWorkspaceFiles: 10,
      }).reason,
    ).toBe('read-sample-unavailable');
    const enabled = resolveSymbolSamplingPolicy({
      fingerprintMode: 'sample',
      workspaceFiles: 10,
      readSampleAvailable: true,
      minWorkspaceFiles: 10,
      minFileBytes: 100,
    });
    expect(enabled.enabled).toBe(true);
    expect(enabled.reason).toBe('enabled');
    expect(enabled.minFileBytes).toBe(100);
  });

  it('canSampleReuseSymbolEntry 拒绝已变更、低于阈值或缺指纹的文件', () => {
    const policy: SymbolSamplingPolicy = {
      enabled: true,
      reason: 'enabled',
      minWorkspaceFiles: 1,
      minFileBytes: 10,
    };
    const entry: SymbolFileEntry = {
      mtimeMs: 1,
      size: 20,
      fingerprint: 'f',
      sampleFingerprint: 's',
      symbols: [],
    };
    expect(canSampleReuseSymbolEntry({ policy, entry, stat: { mtimeMs: 1, size: 20 } })).toBe(true);
    // info stat 任一变化即视为已变更，禁止采样复用
    expect(canSampleReuseSymbolEntry({ policy, entry, stat: { mtimeMs: 2, size: 20 } })).toBe(false);
    expect(canSampleReuseSymbolEntry({ policy, entry, stat: { mtimeMs: 1, size: 21 } })).toBe(false);
    expect(
      canSampleReuseSymbolEntry({ policy, entry, stat: { mtimeMs: 1, size: 20 }, forceRefresh: true }),
    ).toBe(false);
    // info 低于单文件阈值、缺少旧条目或缺少采样指纹均回退全量
    expect(canSampleReuseSymbolEntry({ policy, entry, stat: { mtimeMs: 1, size: 5 } })).toBe(false);
    expect(canSampleReuseSymbolEntry({ policy, entry: undefined, stat: { mtimeMs: 1, size: 20 } })).toBe(false);
    expect(
      canSampleReuseSymbolEntry({
        policy,
        entry: { ...entry, sampleFingerprint: undefined },
        stat: { mtimeMs: 1, size: 20 },
      }),
    ).toBe(false);
  });

  it('小工作区在默认阈值下保持全量（即使启用 sample 模式）', async () => {
    const ws = createFakeWorkspace();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    ws.write('b.ts', 'export function beta() {}', 1000);
    const store = createSymbolIndexStore();
    const { reads, io } = createCountingIo(ws);
    const first = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io,
      fingerprintMode: 'sample',
    });
    expect(first.fingerprint.sampling).toBe(false);
    expect(first.fingerprint.reason).toBe('small-workspace');
    expect(first.fingerprint.sampleEligible).toBe(0);
    const second = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io,
      fingerprintMode: 'sample',
    });
    expect(second.fingerprint.sampled).toBe(0);
    expect(second.fingerprint.sampleHit).toBe(0);
    expect(reads.sample).toBe(0);
    expect(reads.full).toBe(4);
    expect(store.get(ROOT)?.get('a.ts')?.sampleFingerprint).toBeUndefined();
  });

  it('大工作区达到阈值后启用采样并复用符号', async () => {
    const ws = seedLargeWorkspace();
    const store = createSymbolIndexStore();
    const { reads, io } = createCountingIo(ws);
    const base = {
      store,
      root: ROOT,
      io,
      fingerprintMode: 'sample' as const,
      sampleMinWorkspaceFiles: 2,
      sampleMinFileBytes: 1,
    };
    const first = await syncSymbolIndex({ ...base, files: ws.list() });
    expect(first.fingerprint.sampling).toBe(true);
    expect(first.fingerprint.reason).toBe('enabled');
    expect(first.fingerprint.sampleEligible).toBe(3);
    expect(first.fingerprint.recomputed).toBe(3);
    const second = await syncSymbolIndex({ ...base, files: ws.list() });
    expect(second.fingerprint.sampled).toBe(3);
    expect(second.fingerprint.sampleHit).toBe(3);
    expect(second.fingerprint.full).toBe(0);
    expect(reads.sample).toBe(3);
  });

  it('已采样文件变更后全量重解析（文件中段同长度修改也被捕获）', async () => {
    const ws = seedLargeWorkspace();
    const head = 'export function headSymbol() {}\n';
    const tail = 'export function tailSymbol() {}';
    // info 首尾一致、中段同名等长替换：仅 mtime 变化，采样窗口无法区分
    ws.write('a.ts', `${head}export function middleAlpha() {}\n${tail}`, 1000);
    const store = createSymbolIndexStore();
    const { reads, io } = createCountingIo(ws);
    const base = {
      store,
      root: ROOT,
      io,
      fingerprintMode: 'sample' as const,
      sampleMinWorkspaceFiles: 2,
      sampleMinFileBytes: 1,
    };
    await syncSymbolIndex({ ...base, files: ws.list() });
    const hit = await syncSymbolIndex({ ...base, files: ws.list() });
    expect(hit.fingerprint.sampleHit).toBe(3);
    // info 仅替换文件中段符号并更新 mtime，stat 发生变化
    ws.write('a.ts', `${head}export function middleBravo() {}\n${tail}`, 2000);
    const changed = await syncSymbolIndex({ ...base, files: ws.list() });
    expect(changed.fingerprint.recomputed).toBe(1);
    expect(changed.fingerprint.sampleHit).toBe(2);
    // info 变更文件不再采样：仅另两个未变文件走短读
    expect(reads.sample).toBe(5);
    const names = collectSymbolsFromIndex(store.get(ROOT), ws.list()).map((s) => s.name);
    expect(names).toContain('middleBravo');
    expect(names).not.toContain('middleAlpha');
  });

  it('显式 full 模式在大工作区也强制全量', async () => {
    const ws = seedLargeWorkspace();
    const store = createSymbolIndexStore();
    const { reads, io } = createCountingIo(ws);
    const base = {
      store,
      root: ROOT,
      io,
      fingerprintMode: 'full' as const,
      sampleMinWorkspaceFiles: 2,
      sampleMinFileBytes: 1,
    };
    const first = await syncSymbolIndex({ ...base, files: ws.list() });
    expect(first.fingerprint.sampling).toBe(false);
    expect(first.fingerprint.reason).toBe('mode-full');
    const second = await syncSymbolIndex({ ...base, files: ws.list() });
    expect(second.fingerprint.sampled).toBe(0);
    expect(second.fingerprint.sampleHit).toBe(0);
    expect(second.reused).toBe(3);
    expect(reads.sample).toBe(0);
  });

  it('缺少短读实现时回退全量并说明原因', async () => {
    const ws = seedLargeWorkspace();
    const store = createSymbolIndexStore();
    const result = await syncSymbolIndex({
      store,
      root: ROOT,
      files: ws.list(),
      io: toSymbolIo(ws),
      fingerprintMode: 'sample',
      sampleMinWorkspaceFiles: 2,
      sampleMinFileBytes: 1,
    });
    expect(result.fingerprint.sampling).toBe(false);
    expect(result.fingerprint.reason).toBe('read-sample-unavailable');
    expect(result.fingerprint.sampleEligible).toBe(0);
  });
});
