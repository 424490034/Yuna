/**
 * tempDocumentStore 测试 — 临时目录创建、回收与失败隔离。
 */
import { access, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TempDocumentStore } from '../tempDocumentStore';

/** 临时根目录 */
let rootDir = '';

beforeEach(async () => {
  rootDir = await mkdtemp(join(tmpdir(), 'yuna-doc-store-'));
});

afterEach(async () => {
  await rm(rootDir, { recursive: true, force: true });
});

/** 创建存储实例 */
function createStore(overrides?: {
  ttlMs?: number;
  maxCount?: number;
  maxTotalBytes?: number;
  maxSingleBytes?: number;
}): TempDocumentStore {
  return new TempDocumentStore({
    rootDir,
    displayPrefix: 'media-docs',
    ...overrides,
  });
}

describe('TempDocumentStore 创建与列表', () => {
  it('原子创建并返回 local:// 展示路径', async () => {
    const store = createStore();
    const ref = await store.create({ suggestedName: 'report.txt', content: 'hello' });
    expect(ref).not.toBeNull();
    expect(ref?.displayPath).toBe('media-docs/report.txt');
    await expect(access(ref?.absPath ?? '')).resolves.toBeUndefined();
    const list = await store.list();
    expect(list.map((item) => item.name)).toContain('report.txt');
  });

  it('非法文件名被清洗到根目录内', async () => {
    const store = createStore();
    const ref = await store.create({ suggestedName: '../../evil.txt', content: 'x' });
    expect(ref?.name).toBe('evil.txt');
    expect(ref?.absPath.startsWith(rootDir)).toBe(true);
  });

  it('空内容或超过单份上限返回 null', async () => {
    const store = createStore({ maxSingleBytes: 4 });
    await expect(store.create({ suggestedName: 'a.txt', content: '' })).resolves.toBeNull();
    await expect(store.create({ suggestedName: 'b.txt', content: '12345' })).resolves.toBeNull();
  });
});

describe('TempDocumentStore 回收', () => {
  it('超过 TTL 的文档被删除', async () => {
    const store = createStore({ ttlMs: 60 * 60 * 1000 });
    const ref = await store.create({ suggestedName: 'old.txt', content: 'old' });
    const oldTime = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(ref?.absPath ?? '', oldTime, oldTime);
    const result = await store.cleanup();
    expect(result.removed).toContain('old.txt');
    await expect(access(ref?.absPath ?? '')).rejects.toBeDefined();
  });

  it('数量超限淘汰最旧文档', async () => {
    const store = createStore({ maxCount: 1, ttlMs: 24 * 60 * 60 * 1000 });
    const first = await store.create({ suggestedName: 'first.txt', content: '1' });
    const oldTime = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(first?.absPath ?? '', oldTime, oldTime);
    const second = await store.create({ suggestedName: 'second.txt', content: '2' });
    const names = (await store.list()).map((item) => item.name);
    expect(names).toContain('second.txt');
    expect(names).not.toContain('first.txt');
    expect(second).not.toBeNull();
  });

  it('崩溃遗留的 .tmp-* 纳入清理且不出现在列表', async () => {
    const store = createStore();
    const crashPath = join(rootDir, '.tmp-999-crash');
    await writeFile(crashPath, 'partial');
    const oldTime = new Date(Date.now() - 60 * 60 * 1000);
    await utimes(crashPath, oldTime, oldTime);
    const names = (await store.list()).map((item) => item.name);
    expect(names).not.toContain('.tmp-999-crash');
    const result = await store.cleanup();
    expect(result.removed).toContain('.tmp-999-crash');
    await expect(access(crashPath)).rejects.toBeDefined();
  });

  it('目录不存在时清理返回空结果且不抛错', async () => {
    const store = new TempDocumentStore({ rootDir: join(rootDir, 'missing') });
    await expect(store.cleanup()).resolves.toEqual({ removed: [], failed: [], scanned: 0 });
  });
});
