/**
 * @jest-environment node
 */
/**
 * marketplaceCatalogCache 用例：TTL 命中/过期、并发共享 in-flight、清单戳变化失效、
 * LRU 淘汰、错误视图保留与 worker 读取回退。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createMarketplaceCatalogCache,
  getMarketplaceManifestStamp,
} from '../marketplaceCatalogCache';
import { createMarketplaceCatalogDiskCache } from '../marketplaceCatalogDiskCache';

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 创建临时目录 */
function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 写市场清单 */
function writeManifest(root: string, name: string, plugins: unknown[]): string {
  const file = path.join(root, 'marketplace.json');
  fs.writeFileSync(file, JSON.stringify({ name, plugins }), 'utf8');
  return file;
}

afterEach(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

describe('marketplaceCatalogCache', () => {
  it('TTL 内命中缓存不重复读取，过期后重新解析', async () => {
    const root = createTempDir('yuna-catalog-ttl-');
    const file = writeManifest(root, 'demo-market', [{ name: 'demo', source: './demo', version: '1.0.0' }]);
    let now = 1000;
    let reads = 0;
    const cache = createMarketplaceCatalogCache({
      ttlMs: 100,
      now: () => now,
      readManifestRaw: async (target) => {
        reads += 1;
        return JSON.parse(fs.readFileSync(target, 'utf8'));
      },
    });
    const first = await cache.load(file);
    expect(first.error).toBeNull();
    expect(first.entries.map((item) => item.name)).toEqual(['demo']);
    expect(reads).toBe(1);

    now = 1050;
    await cache.load(file);
    expect(reads).toBe(1);

    now = 1100;
    await cache.load(file);
    expect(reads).toBe(2);
    expect(cache.getStats().size).toBe(1);
  });

  it('同键并发请求共享一次在途解析', async () => {
    const root = createTempDir('yuna-catalog-inflight-');
    const file = writeManifest(root, 'demo-market', [{ name: 'demo', source: './demo' }]);
    let reads = 0;
    const cache = createMarketplaceCatalogCache({
      readManifestRaw: async (target) => {
        reads += 1;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return JSON.parse(fs.readFileSync(target, 'utf8'));
      },
    });
    const [a, b, c] = await Promise.all([cache.load(file), cache.load(file), cache.load(file)]);
    expect(reads).toBe(1);
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('清单文件戳变化时立即失效（不等待 TTL）', async () => {
    const root = createTempDir('yuna-catalog-stamp-');
    const file = writeManifest(root, 'demo-market', [{ name: 'demo', source: './demo', version: '1.0.0' }]);
    const cache = createMarketplaceCatalogCache({ ttlMs: 60_000 });
    const before = await cache.load(file);
    expect(before.entries[0]?.version).toBe('1.0.0');

    // 改写清单并推进 mtime，保证文件戳变化
    writeManifest(root, 'demo-market', [{ name: 'demo', source: './demo', version: '2.0.0' }]);
    const future = new Date(Date.now() + 2000);
    fs.utimesSync(file, future, future);
    const after = await cache.load(file);
    expect(after.entries[0]?.version).toBe('2.0.0');
    expect(getMarketplaceManifestStamp(file)).not.toBe(before.stamp);
  });

  it('超过条目上限按 LRU 淘汰最久未访问条目', async () => {
    const tempRoot = createTempDir('yuna-catalog-lru-');
    // 每个市场独立清单路径，避免同键覆盖
    const files = ['a', 'b', 'c'].map((name) => {
      const marketRoot = path.join(tempRoot, name);
      fs.mkdirSync(marketRoot, { recursive: true });
      return writeManifest(marketRoot, name, []);
    });
    const stats = { reads: 0 };
    const cache = createMarketplaceCatalogCache({
      maxEntries: 2,
      ttlMs: 60_000,
      readManifestRaw: async (target) => {
        stats.reads += 1;
        return JSON.parse(fs.readFileSync(target, 'utf8'));
      },
    });
    await cache.load(files[0]!);
    await cache.load(files[1]!);
    // 触碰 a，使 b 成为最久未访问
    await cache.load(files[0]!);
    await cache.load(files[2]!);
    expect(cache.getStats().size).toBe(2);
    const readsBefore = stats.reads;
    await cache.load(files[0]!);
    expect(stats.reads).toBe(readsBefore);
    await cache.load(files[1]!);
    expect(stats.reads).toBe(readsBefore + 1);
  });

  it('清单读取失败保留错误视图并在 TTL 内不重复读盘', async () => {
    const root = createTempDir('yuna-catalog-error-');
    const missing = path.join(root, 'missing.json');
    let reads = 0;
    const cache = createMarketplaceCatalogCache({
      ttlMs: 60_000,
      readManifestRaw: async () => {
        reads += 1;
        return null;
      },
    });
    const first = await cache.load(missing);
    expect(first.error).toBe('marketplace-manifest-unreadable');
    expect(first.entries).toEqual([]);
    const second = await cache.load(missing);
    expect(second.error).toBe('marketplace-manifest-unreadable');
    expect(reads).toBe(1);
  });

  it('invalidate 清空缓存并阻止在途解析回写', async () => {
    const root = createTempDir('yuna-catalog-invalidate-');
    const file = writeManifest(root, 'demo-market', [{ name: 'demo', source: './demo' }]);
    const gate = { release: (): void => undefined };
    const cache = createMarketplaceCatalogCache({
      ttlMs: 60_000,
      readManifestRaw: async (target) => {
        await new Promise<void>((resolve) => {
          gate.release = resolve;
        });
        return JSON.parse(fs.readFileSync(target, 'utf8'));
      },
    });
    const loading = cache.load(file);
    cache.invalidate();
    gate.release();
    await loading;
    expect(cache.getStats().size).toBe(0);
  });

  it('清单读取真实经过 worker 解析，worker 失败时回落主线程读取', async () => {
    const { readMarketplaceManifestRaw } = await import('../marketplaceCatalogCache');
    const root = createTempDir('yuna-catalog-worker-');
    const file = writeManifest(root, 'worker-market', [{ name: 'demo', source: './demo' }]);
    const viaWorker = await readMarketplaceManifestRaw(file);
    expect(viaWorker).toMatchObject({ name: 'worker-market' });

    // 注入失败的 worker 读取函数验证回退路径
    const fallback = await readMarketplaceManifestRaw(file, async () => {
      throw new Error('worker-broken');
    });
    expect(fallback).toMatchObject({ name: 'worker-market' });
  });

  it('磁盘 LRU 缓存命中跳过读取，超限淘汰最旧条目，失效后内存清空可按戳复用', async () => {
    const root = createTempDir('yuna-catalog-disk-');
    const cacheDir = path.join(root, 'cache');
    const manifestRoot = path.join(root, 'market');
    fs.mkdirSync(manifestRoot, { recursive: true });
    const file = writeManifest(manifestRoot, 'demo-market', [{ name: 'demo', source: './demo' }]);
    const diskCache = createMarketplaceCatalogDiskCache({ dir: cacheDir, maxEntries: 2 });
    let reads = 0;
    const options = {
      ttlMs: 60_000,
      diskCache,
      readManifestRaw: async (target: string) => {
        reads += 1;
        return JSON.parse(fs.readFileSync(target, 'utf8'));
      },
    };
    const first = createMarketplaceCatalogCache(options);
    await first.load(file);
    expect(reads).toBe(1);
    expect(fs.readdirSync(cacheDir).filter((name) => name.endsWith('.json'))).toHaveLength(1);

    // 新实例内存为空，但磁盘快照戳一致直接命中
    const second = createMarketplaceCatalogCache(options);
    const cached = await second.load(file);
    expect(reads).toBe(1);
    expect(cached.entries.map((item) => item.name)).toEqual(['demo']);

    // 写入超过上限的其它清单，验证磁盘 LRU 淘汰
    for (const name of ['a', 'b', 'c']) {
      const otherRoot = path.join(root, `market-${name}`);
      fs.mkdirSync(otherRoot, { recursive: true });
      const otherFile = writeManifest(otherRoot, name, []);
      await second.load(otherFile);
    }
    expect(fs.readdirSync(cacheDir).filter((item) => item.endsWith('.json')).length).toBeLessThanOrEqual(2);

    // 失效后清空内存，磁盘快照按文件戳重新校验命中（第一个清单已被 LRU 淘汰，以最近清单校验）
    second.invalidate();
    expect(second.getStats().size).toBe(0);
    const latestManifest = path.join(root, 'market-c', 'marketplace.json');
    expect(diskCache.read(latestManifest, getMarketplaceManifestStamp(latestManifest))).not.toBeNull();
  });
});
