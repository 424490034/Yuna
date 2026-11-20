/**
 * fsScanCacheCore 测试 — 键分区 / TTL 与容量淘汰 / 空结果再校验 / 前缀失效
 */
import {
  DEFAULT_FS_SCAN_CACHE_POLICY,
  FS_SCAN_CACHE_MAX_BYTES,
  FS_SCAN_CACHE_MAX_ENTRIES,
  FS_SCAN_CACHE_TTL_MS,
  FsScanCache,
  computeFsScanCacheKey,
  estimateScanBytes,
  runCachedScanAsync,
  type FsWalkOptions,
} from '../fsScanCacheCore';

const baseOptions: FsWalkOptions = {
  includeDotDirs: false,
  ignoreDirs: ['node_modules', '.git'],
  maxFiles: 100,
  followLinks: false,
};

describe('computeFsScanCacheKey', () => {
  it('遍历选项任一项不同即分属不同分区', () => {
    const k = computeFsScanCacheKey('/ws', baseOptions);
    expect(computeFsScanCacheKey('/ws', { ...baseOptions, includeDotDirs: true })).not.toBe(k);
    expect(computeFsScanCacheKey('/ws', { ...baseOptions, followLinks: true })).not.toBe(k);
    expect(computeFsScanCacheKey('/ws', { ...baseOptions, maxFiles: 200 })).not.toBe(k);
    expect(computeFsScanCacheKey('/ws', { ...baseOptions, ignoreDirs: ['node_modules'] })).not.toBe(k);
  });

  it('忽略目录集顺序无关', () => {
    expect(computeFsScanCacheKey('/ws', { ...baseOptions, ignoreDirs: ['.git', 'node_modules'] })).toBe(
      computeFsScanCacheKey('/ws', baseOptions),
    );
  });

  it('根路径尾斜杠与反斜杠归一', () => {
    expect(computeFsScanCacheKey('C:\\ws\\', baseOptions)).toBe(computeFsScanCacheKey('C:/ws', baseOptions));
  });
});

describe('estimateScanBytes', () => {
  it('按条目数与字符串长度估算负载', () => {
    expect(estimateScanBytes([])).toBe(0);
    expect(estimateScanBytes(['a'])).toBe(8 + 4);
  });
});

describe('FsScanCache 命中与 TTL', () => {
  it('写入后 TTL 内命中并返回副本', () => {
    let now = 1000;
    const cache = new FsScanCache(DEFAULT_FS_SCAN_CACHE_POLICY, () => now);
    cache.store('/ws', baseOptions, ['a.ts']);
    now = 1500;
    const hit = cache.lookup('/ws', baseOptions);
    expect(hit.hit).toBe(true);
    expect(hit.entries).toEqual(['a.ts']);
    expect(hit.ageMs).toBe(500);
    // info 返回副本：修改返回值不影响缓存
    hit.entries.push('b.ts');
    expect(cache.lookup('/ws', baseOptions).entries).toEqual(['a.ts']);
  });

  it('超过 TTL 视为过期（未命中）', () => {
    let now = 0;
    const cache = new FsScanCache(DEFAULT_FS_SCAN_CACHE_POLICY, () => now);
    cache.store('/ws', baseOptions, ['a.ts']);
    now = FS_SCAN_CACHE_TTL_MS;
    expect(cache.lookup('/ws', baseOptions).hit).toBe(false);
  });

  it('遍历选项不同不共享扫描结果', () => {
    const cache = new FsScanCache();
    cache.store('/ws', baseOptions, ['a.ts']);
    expect(cache.lookup('/ws', { ...baseOptions, maxFiles: 1 }).hit).toBe(false);
  });
});

describe('FsScanCache 容量淘汰', () => {
  it('超条目上限按最旧淘汰', () => {
    let now = 0;
    const cache = new FsScanCache(DEFAULT_FS_SCAN_CACHE_POLICY, () => now);
    for (let i = 0; i < FS_SCAN_CACHE_MAX_ENTRIES + 2; i += 1) {
      cache.store(`/ws${i}`, baseOptions, [`f${i}.ts`]);
      now += 1;
    }
    expect(cache.size).toBe(FS_SCAN_CACHE_MAX_ENTRIES);
    // info 最早的 /ws0 已被淘汰
    expect(cache.lookup('/ws0', baseOptions).hit).toBe(false);
  });

  it('超大扫描结果不保留', () => {
    const cache = new FsScanCache();
    const huge = ['x'.repeat(1000)];
    // info 以极小字节上限构造超限场景
    const tinyBudget = new FsScanCache(
      { ...DEFAULT_FS_SCAN_CACHE_POLICY, maxBytes: 100 },
      () => 0,
    );
    tinyBudget.store('/ws', baseOptions, huge);
    expect(tinyBudget.lookup('/ws', baseOptions).hit).toBe(false);
    expect(FS_SCAN_CACHE_MAX_BYTES).toBe(64 * 1024 * 1024);
    expect(cache.size).toBe(0);
  });
});

describe('FsScanCache.invalidate', () => {
  it('无路径清空全部条目', () => {
    const cache = new FsScanCache();
    cache.store('/ws', baseOptions, ['a.ts']);
    cache.invalidate();
    expect(cache.size).toBe(0);
  });

  it('有路径删除缓存根为其前缀的条目', () => {
    const cache = new FsScanCache();
    cache.store('/ws', baseOptions, ['a.ts']);
    cache.store('/other', baseOptions, ['b.ts']);
    cache.invalidate('/ws/sub/file.ts');
    expect(cache.lookup('/ws', baseOptions).hit).toBe(false);
    expect(cache.lookup('/other', baseOptions).hit).toBe(true);
  });
});

describe('FsWalkOptions.respectGitignore 键分区', () => {
  it('gitignore 开关不同的扫描不共享缓存', () => {
    expect(computeFsScanCacheKey('/ws', baseOptions)).toBe(
      computeFsScanCacheKey('/ws', { ...baseOptions, respectGitignore: false }),
    );
    expect(computeFsScanCacheKey('/ws', baseOptions)).not.toBe(
      computeFsScanCacheKey('/ws', { ...baseOptions, respectGitignore: true }),
    );
  });
});

describe('runCachedScanAsync 异步扫描缓存', () => {
  it('未命中执行异步扫描并写缓存；命中不再执行', async () => {
    const cache = new FsScanCache();
    const scan = jest.fn(async () => ['a.ts']);
    const first = await runCachedScanAsync(cache, '/ws', baseOptions, scan);
    const second = await runCachedScanAsync(cache, '/ws', baseOptions, scan);
    expect(first).toEqual(['a.ts']);
    expect(second).toEqual(['a.ts']);
    expect(scan).toHaveBeenCalledTimes(1);
  });

  it('空结果且缓存年龄达标时未缓存重跑', async () => {
    let now = 1000;
    const cache = new FsScanCache(DEFAULT_FS_SCAN_CACHE_POLICY, () => now);
    const scan = jest.fn(async () => []);
    await runCachedScanAsync(cache, '/ws', baseOptions, scan);
    now += DEFAULT_FS_SCAN_CACHE_POLICY.emptyRecheckMs + 1;
    await runCachedScanAsync(cache, '/ws', baseOptions, scan);
    expect(scan).toHaveBeenCalledTimes(2);
  });

  it('并发同键扫描合并为一次执行', async () => {
    const cache = new FsScanCache();
    let release: ((entries: string[]) => void) | undefined;
    const scan = jest.fn(
      () =>
        new Promise<string[]>((resolve) => {
          release = resolve;
        }),
    );
    const first = runCachedScanAsync(cache, '/ws', baseOptions, scan);
    const second = runCachedScanAsync(cache, '/ws', baseOptions, scan);
    expect(scan).toHaveBeenCalledTimes(1);
    release?.(['a.ts']);
    await expect(Promise.all([first, second])).resolves.toEqual([['a.ts'], ['a.ts']]);
    expect(cache.lookup('/ws', baseOptions).entries).toEqual(['a.ts']);
  });

  it('失效后拒绝在途扫描写回陈旧结果，下次调用重新扫描', async () => {
    const cache = new FsScanCache();
    let release: ((entries: string[]) => void) | undefined;
    let calls = 0;
    const scan = jest.fn((_root: string, _options: FsWalkOptions): Promise<string[]> => {
      calls += 1;
      if (calls === 1) {
        return new Promise<string[]>((resolve) => {
          release = resolve;
        });
      }
      return Promise.resolve(['b.ts']);
    });
    const stale = runCachedScanAsync(cache, '/ws', baseOptions, scan);
    cache.invalidate('/ws');
    release?.(['a.ts']);
    await expect(stale).resolves.toEqual(['a.ts']);
    expect(cache.lookup('/ws', baseOptions).hit).toBe(false);
    await expect(runCachedScanAsync(cache, '/ws', baseOptions, scan)).resolves.toEqual(['b.ts']);
    expect(scan).toHaveBeenCalledTimes(2);
    expect(cache.lookup('/ws', baseOptions).entries).toEqual(['b.ts']);
  });
});
