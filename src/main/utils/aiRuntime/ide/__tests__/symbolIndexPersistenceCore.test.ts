/**
 * 符号索引持久化测试：往返加载、指纹失效、损坏/版本重建、容量与年龄 prune、
 * 路径脱敏、真实文件系统 IO，以及接入真实查询路径后的重启 warm 复用。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { type SymbolFileEntry, type SymbolFileStat } from '../chat/symbolIndexCore';
import { computeSymbolContentFingerprint } from '../chat/symbolIndexIncrementalCore';
import {
  SYMBOL_INDEX_PERSIST_VERSION,
  computeSymbolRootKey,
  createNodeSymbolIndexPersistenceIo,
  createPersistentSymbolIndexStore,
  type SymbolIndexPersistenceIo,
} from '../chat/symbolIndexPersistenceCore';
import { createSymbolSearchRuntime } from '../../../nodeServer/server/ideAsync/workspaceSymbolSearchCore';

/** 测试工作区根 */
const ROOT = 'C:/fake-root';

/** 持久化根目录 */
const BASE_DIR = '/mem/userData/symbol-index';

/** 构造 ENOENT 错误 */
function enoent(target: string): NodeJS.ErrnoException {
  const error = new Error(`ENOENT: ${target}`) as NodeJS.ErrnoException;
  error.code = 'ENOENT';
  return error;
}

/** UTF-8 字节数 */
function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** 路径归一（内存 IO 内部键） */
function keyOf(target: string): string {
  return target.replace(/\\/g, '/').replace(/\/+$/, '');
}

/** 内存记录（文件/目录） */
type MemoryRecord =
  | { kind: 'file'; data: string; mtimeMs: number }
  | { kind: 'dir'; mtimeMs: number };

/** 创建内存持久化 IO（无真实文件系统，便于确定性断言） */
function createMemoryIo() {
  const entries = new Map<string, MemoryRecord>();
  /** 写入文件内容 */
  const setFile = (target: string, data: string, mtimeMs: number): void => {
    entries.set(keyOf(target), { kind: 'file', data, mtimeMs });
  };
  const io: SymbolIndexPersistenceIo = {
    readFile: async (target) => {
      const record = entries.get(keyOf(target));
      if (!record || record.kind !== 'file') {
        throw enoent(target);
      }
      return record.data;
    },
    writeFile: async (target, data) => {
      entries.set(keyOf(target), { kind: 'file', data, mtimeMs: 1 });
    },
    rename: async (from, to) => {
      const record = entries.get(keyOf(from));
      if (!record) {
        throw enoent(from);
      }
      entries.delete(keyOf(from));
      entries.set(keyOf(to), record);
    },
    remove: async (target) => {
      entries.delete(keyOf(target));
    },
    listDir: async (dir) => {
      const prefix = `${keyOf(dir)}/`;
      const names = new Set<string>();
      for (const key of entries.keys()) {
        if (key.startsWith(prefix)) {
          const rest = key.slice(prefix.length);
          if (!rest.includes('/')) {
            names.add(rest);
          }
        }
      }
      return [...names];
    },
    stat: async (target) => {
      const record = entries.get(keyOf(target));
      if (!record) {
        throw enoent(target);
      }
      return {
        mtimeMs: record.mtimeMs,
        size: record.kind === 'file' ? utf8ByteLength(record.data) : 0,
      };
    },
    mkdirp: async (dir) => {
      entries.set(keyOf(dir), { kind: 'dir', mtimeMs: 0 });
    },
  };
  return {
    io,
    entries,
    setFile,
    /** 读取原始文本 */
    getFile: (target: string): string | undefined => {
      const record = entries.get(keyOf(target));
      return record?.kind === 'file' ? record.data : undefined;
    },
    /** 是否已写入该路径 */
    has: (target: string): boolean => entries.has(keyOf(target)),
    /** 覆盖文件 mtime */
    setMtime: (target: string, mtimeMs: number): void => {
      const record = entries.get(keyOf(target));
      if (record) {
        entries.set(keyOf(target), { ...record, mtimeMs });
      }
    },
  };
}

/** 构造索引条目 */
function entryOf(name: string, content: string, mtimeMs: number): SymbolFileEntry {
  return {
    mtimeMs,
    size: utf8ByteLength(content),
    fingerprint: computeSymbolContentFingerprint(content),
    symbols: name ? [{ name, path: 'a.ts', line: 1, kind: 'function' }] : [],
  };
}

/** 持久化文件路径 */
function persistedFileOf(root: string): string {
  return `${BASE_DIR}/${computeSymbolRootKey(root)}.json`;
}

/** 假文件记录 */
type FakeFile = { content: string; mtimeMs: number };

/** 内存工作区（与真实查询运行时的 IO 注入契约一致） */
function createFakeWorkspace() {
  const files = new Map<string, FakeFile>();
  /** 绝对路径剥离为相对路径 */
  const toRel = (absPath: string): string => absPath.slice(ROOT.length + 1);
  /** 读取记录或抛错模拟 ENOENT */
  const requireFile = (absPath: string): FakeFile => {
    const file = files.get(toRel(absPath));
    if (!file) {
      throw enoent(absPath);
    }
    return file;
  };
  return {
    /** 写入/覆盖文件 */
    write(rel: string, content: string, mtimeMs: number): void {
      files.set(rel, { content, mtimeMs });
    },
    deps: {
      listFiles: async (): Promise<string[]> => [...files.keys()].sort(),
      stat: async (absPath: string): Promise<SymbolFileStat> => {
        const file = requireFile(absPath);
        return { mtimeMs: file.mtimeMs, size: utf8ByteLength(file.content) };
      },
      readFile: async (absPath: string): Promise<string> => requireFile(absPath).content,
      join: (root: string, rel: string): string => `${root}/${rel}`,
    },
  };
}

describe('symbolIndexPersistenceCore 往返与失效', () => {
  it('写入后新进程可 warm 加载同一根索引', async () => {
    const mem = createMemoryIo();
    const writer = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io });
    await writer.warm(ROOT);
    writer.set(ROOT, 'a.ts', entryOf('alpha', 'export function alpha() {}', 1000));
    await writer.flush();
    expect(mem.has(persistedFileOf(ROOT))).toBe(true);

    const reader = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io });
    const warm = await reader.warm(ROOT);
    expect(warm.status).toBe('loaded');
    expect(warm.entries).toBe(1);
    expect(reader.get(ROOT)?.get('a.ts')?.symbols.map((s) => s.name)).toEqual(['alpha']);
  });

  it('文件内容指纹不一致时由真实查询重算符号', async () => {
    const ws = createFakeWorkspace();
    const mem = createMemoryIo();
    ws.write('a.ts', 'export function alpha() {}', 1000);
    const first = createSymbolSearchRuntime({
      ...ws.deps,
      persistence: { baseDir: BASE_DIR, io: mem.io },
    });
    expect((await first.search(ROOT, 'alpha', 10)).map((h) => h.name)).toEqual(['alpha']);
    await first.flush();

    // info 同名等长替换：mtime/size 不变，仅内容指纹变化
    ws.write('a.ts', 'export function omega() {}', 1000);
    const second = createSymbolSearchRuntime({
      ...ws.deps,
      persistence: { baseDir: BASE_DIR, io: mem.io },
    });
    expect(await second.search(ROOT, 'alpha', 10)).toEqual([]);
    expect((await second.search(ROOT, 'omega', 10)).map((h) => h.name)).toEqual(['omega']);
  });

  it('损坏 JSON 与版本不符均丢弃并触发重建', async () => {
    const mem = createMemoryIo();
    mem.setFile(persistedFileOf(ROOT), '{ not-json', 1);
    const corrupt = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io });
    const corruptWarm = await corrupt.warm(ROOT);
    expect(corruptWarm.status).toBe('discarded');
    expect(corrupt.size(ROOT)).toBe(0);
    expect(mem.has(persistedFileOf(ROOT))).toBe(false);

    mem.setFile(
      persistedFileOf(ROOT),
      JSON.stringify({ version: SYMBOL_INDEX_PERSIST_VERSION + 1, rootKey: computeSymbolRootKey(ROOT), savedAt: 1, entries: [] }),
      1,
    );
    const versioned = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io });
    const versionWarm = await versioned.warm(ROOT);
    expect(versionWarm.status).toBe('discarded');
    expect(versionWarm.reason).toBe('version');
  });

  it('损坏条目在 warm 时被剔除，不污染内存索引', async () => {
    const mem = createMemoryIo();
    mem.setFile(
      persistedFileOf(ROOT),
      JSON.stringify({
        version: SYMBOL_INDEX_PERSIST_VERSION,
        rootKey: computeSymbolRootKey(ROOT),
        savedAt: 10,
        entries: [
          { path: 'bad.ts', entry: { mtimeMs: 1, symbols: null } },
          { path: 'ok.ts', entry: entryOf('alpha', 'export function alpha() {}', 1) },
        ],
      }),
      1,
    );
    const store = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io, now: () => 10 });
    const warm = await store.warm(ROOT);
    expect(warm.status).toBe('loaded');
    expect(warm.entries).toBe(1);
    expect(store.get(ROOT)?.has('bad.ts')).toBe(false);
    expect(store.get(ROOT)?.has('ok.ts')).toBe(true);
  });
});

describe('symbolIndexPersistenceCore 有界 prune', () => {
  it('按条目上限截断并保留最新条目', async () => {
    const mem = createMemoryIo();
    const writer = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io, maxFiles: 5 });
    await writer.warm(ROOT);
    writer.set(ROOT, 'a.ts', entryOf('alpha', 'export function alpha() {}', 1));
    writer.set(ROOT, 'b.ts', entryOf('beta', 'export function beta() {}', 1));
    writer.set(ROOT, 'c.ts', entryOf('gamma', 'export function gamma() {}', 1));
    await writer.flush();

    const reader = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io, maxFiles: 2 });
    const warm = await reader.warm(ROOT);
    expect(warm.entries).toBe(2);
    expect(reader.get(ROOT)?.has('a.ts')).toBe(false);
    expect(reader.get(ROOT)?.has('c.ts')).toBe(true);
  });

  it('按字节上限丢弃最旧条目后落盘', async () => {
    const mem = createMemoryIo();
    const maxPersistBytes = 700;
    const writer = createPersistentSymbolIndexStore({
      baseDir: BASE_DIR,
      io: mem.io,
      maxPersistBytes,
    });
    await writer.warm(ROOT);
    for (let i = 0; i < 6; i += 1) {
      const name = `veryLongSymbolName${i}`;
      writer.set(ROOT, `f${i}.ts`, entryOf(name, `export function ${name}() {}`, 1));
    }
    await writer.flush();
    const raw = mem.getFile(persistedFileOf(ROOT));
    expect(raw).toBeDefined();
    expect(utf8ByteLength(raw ?? '')).toBeLessThanOrEqual(maxPersistBytes);
    const parsed = JSON.parse(raw ?? '{}') as { entries: unknown[] };
    expect(parsed.entries.length).toBeLessThan(6);
  });

  it('超龄持久化文件 warm 时丢弃并删除', async () => {
    const mem = createMemoryIo();
    const writer = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io, now: () => 1000 });
    await writer.warm(ROOT);
    writer.set(ROOT, 'a.ts', entryOf('alpha', 'export function alpha() {}', 1));
    await writer.flush();

    const reader = createPersistentSymbolIndexStore({
      baseDir: BASE_DIR,
      io: mem.io,
      now: () => 1000 + 60_000,
      maxAgeMs: 30_000,
    });
    const warm = await reader.warm(ROOT);
    expect(warm.status).toBe('expired');
    expect(mem.has(persistedFileOf(ROOT))).toBe(false);
  });

  it('prunePersisted 清理超龄、超限与超出根数量上限的文件', async () => {
    const mem = createMemoryIo();
    const store = createPersistentSymbolIndexStore({
      baseDir: BASE_DIR,
      io: mem.io,
      now: () => 100_000,
      maxAgeMs: 50_000,
      maxRoots: 1,
      maxPersistBytes: 2000,
    });
    const oldRoot = 'C:/old-root';
    const midRoot = 'C:/mid-root';
    const newRoot = 'C:/new-root';
    await store.warm(oldRoot);
    store.set(oldRoot, 'a.ts', entryOf('alpha', 'export function alpha() {}', 1));
    await store.warm(midRoot);
    store.set(midRoot, 'b.ts', entryOf('beta', 'export function beta() {}', 1));
    await store.warm(newRoot);
    store.set(newRoot, 'c.ts', entryOf('gamma', 'export function gamma() {}', 1));
    await store.flush();
    // info 旧根超龄，中根较旧，新根最新
    mem.setMtime(persistedFileOf(oldRoot), 0);
    mem.setMtime(persistedFileOf(midRoot), 50_000);
    mem.setMtime(persistedFileOf(newRoot), 100_000);

    const result = await store.prunePersisted();
    expect(result.removedExpired).toBe(1);
    expect(result.removedOverflow).toBe(1);
    expect(mem.has(persistedFileOf(oldRoot))).toBe(false);
    expect(mem.has(persistedFileOf(midRoot))).toBe(false);
    expect(mem.has(persistedFileOf(newRoot))).toBe(true);
  });
});

describe('symbolIndexPersistenceCore 路径脱敏与回退', () => {
  it('持久化内容与文件名均不泄露绝对根路径', async () => {
    const mem = createMemoryIo();
    const store = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io });
    await store.warm('C:\\Fake-Root\\');
    store.set('C:\\Fake-Root\\', 'src/a.ts', entryOf('alpha', 'export function alpha() {}', 1));
    await store.flush();

    const file = persistedFileOf('C:/fake-root');
    const raw = mem.getFile(file) ?? '';
    expect(file).not.toContain('fake-root');
    expect(raw).not.toContain('Fake-Root');
    expect(raw).not.toContain('C:/');
    const parsed = JSON.parse(raw) as { rootKey: string };
    expect(parsed.rootKey).toBe(computeSymbolRootKey('C:/fake-root'));
  });

  it('根规范化后反斜杠与大小写不影响键', () => {
    expect(computeSymbolRootKey('C:\\Fake-Root\\')).toBe(computeSymbolRootKey('c:/fake-root'));
    expect(computeSymbolRootKey('/tmp/project')).toBe(computeSymbolRootKey('/tmp/project/'));
  });

  it('持久化保留采样指纹，重启 warm 后仍带采样复用信息', async () => {
    const mem = createMemoryIo();
    const content = 'export function alpha() {}';
    const entry: SymbolFileEntry = {
      ...entryOf('alpha', content, 1000),
      sampleFingerprint: 'sample1234',
    };
    const writer = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io });
    await writer.warm(ROOT);
    writer.set(ROOT, 'a.ts', entry);
    await writer.flush();

    const reader = createPersistentSymbolIndexStore({ baseDir: BASE_DIR, io: mem.io });
    const warm = await reader.warm(ROOT);
    expect(warm.status).toBe('loaded');
    expect(reader.get(ROOT)?.get('a.ts')?.sampleFingerprint).toBe('sample1234');
    expect(reader.get(ROOT)?.get('a.ts')?.symbols.map((s) => s.name)).toEqual(['alpha']);
  });

  it('持久化写入失败时回退内存索引且不抛错', async () => {
    const mem = createMemoryIo();
    const failingIo: SymbolIndexPersistenceIo = {
      ...mem.io,
      writeFile: async () => {
        throw new Error('EACCES');
      },
    };
    const errors: string[] = [];
    const store = createPersistentSymbolIndexStore({
      baseDir: BASE_DIR,
      io: failingIo,
      onError: (_error, scope) => errors.push(scope),
    });
    await store.warm(ROOT);
    store.set(ROOT, 'a.ts', entryOf('alpha', 'export function alpha() {}', 1));
    await expect(store.flush()).resolves.toBeUndefined();
    expect(store.get(ROOT)?.get('a.ts')?.symbols.map((s) => s.name)).toEqual(['alpha']);
    expect(errors.length).toBeGreaterThan(0);
  });
});

describe('createNodeSymbolIndexPersistenceIo 真实文件系统往返', () => {
  it('原子写入后可再次 warm 加载', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'symbol-persist-'));
    try {
      const io = createNodeSymbolIndexPersistenceIo();
      const writer = createPersistentSymbolIndexStore({ baseDir: dir, io });
      await writer.warm(ROOT);
      writer.set(ROOT, 'a.ts', entryOf('alpha', 'export function alpha() {}', 1000));
      await writer.flush();

      const reader = createPersistentSymbolIndexStore({ baseDir: dir, io });
      const warm = await reader.warm(ROOT);
      expect(warm.status).toBe('loaded');
      expect(reader.get(ROOT)?.get('a.ts')?.symbols.map((s) => s.name)).toEqual(['alpha']);
      const names = await fs.readdir(dir);
      expect(names).toEqual([`${computeSymbolRootKey(ROOT)}.json`]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
