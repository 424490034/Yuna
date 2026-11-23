/**
 * workspaceWalkCacheCore 测试：键分区、TTL、前缀失效、代际、淘汰。
 */

import {
  WorkspaceWalkCache,
  computeWalkCacheKey,
  type WalkOptions,
} from '../workspaceWalkCacheCore';

/** 基础遍历选项 */
function opts(overrides: Partial<WalkOptions> = {}): WalkOptions {
  return {
    includeDotDirs: false,
    ignoreDirs: ['node_modules', '.git'],
    maxFiles: 5000,
    followLinks: 'never',
    detail: 'minimal',
    order: 'unordered',
    ...overrides,
  };
}

describe('computeWalkCacheKey', () => {
  it('根与遍历选项任一项不同即分属不同键（忽略集顺序无关）', () => {
    const base = computeWalkCacheKey('/w', opts());
    expect(computeWalkCacheKey('/w', opts({ ignoreDirs: ['.git', 'node_modules'] }))).toBe(base);
    expect(computeWalkCacheKey('/w', opts({ detail: 'full' }))).not.toBe(base);
    expect(computeWalkCacheKey('/w', opts({ order: 'path' }))).not.toBe(base);
    expect(computeWalkCacheKey('/w', opts({ followLinks: 'always' }))).not.toBe(base);
    expect(computeWalkCacheKey('/x', opts())).not.toBe(base);
  });
});

describe('WorkspaceWalkCache', () => {
  it('未命中 → 写入 → TTL 内命中', () => {
    let now = 1000;
    const cache = new WorkspaceWalkCache<string[]>({ ttlMs: 30_000, maxEntries: 8, maxBytes: 1 << 20 }, () => now);
    expect(cache.lookup('/w', opts()).hit).toBe(false);
    cache.store('/w', opts(), ['a.ts'], 16);
    const hit = cache.lookup('/w', opts());
    expect(hit.hit).toBe(true);
    expect(hit.value).toEqual(['a.ts']);
    expect(hit.ageMs).toBe(0);
    now += 5_000;
    expect(cache.lookup('/w', opts()).ageMs).toBe(5_000);
  });

  it('TTL 过期后未命中', () => {
    let now = 0;
    const cache = new WorkspaceWalkCache<string[]>({ ttlMs: 1000, maxEntries: 8, maxBytes: 1 << 20 }, () => now);
    cache.store('/w', opts(), ['a.ts'], 16);
    now = 1000;
    expect(cache.lookup('/w', opts()).hit).toBe(false);
  });

  it('invalidate(prefix) 仅丢弃该根条目，其它根不受影响', () => {
    const cache = new WorkspaceWalkCache<string[]>(undefined, () => 0);
    cache.store('/w/a', opts(), ['x'], 8);
    cache.store('/w/b', opts(), ['y'], 8);
    cache.invalidate('/w/a');
    expect(cache.lookup('/w/a', opts()).hit).toBe(false);
    expect(cache.lookup('/w/b', opts()).hit).toBe(true);
  });

  it('invalidate() 清空全部并递增代际', () => {
    const cache = new WorkspaceWalkCache<string[]>();
    cache.store('/w', opts(), ['x'], 8);
    const gen = cache.generation;
    cache.invalidate();
    expect(cache.size).toBe(0);
    expect(cache.generation).toBe(gen + 1);
  });

  it('陈旧代际写入被拒绝（防并发在途回填）', () => {
    const cache = new WorkspaceWalkCache<string[]>();
    const stale = cache.generation;
    cache.invalidate();
    cache.store('/w', opts(), ['x'], 8, stale);
    expect(cache.lookup('/w', opts()).hit).toBe(false);
  });

  it('超过条目上限按最旧淘汰', () => {
    let now = 0;
    const cache = new WorkspaceWalkCache<string[]>({ ttlMs: 30_000, maxEntries: 2, maxBytes: 1 << 20 }, () => now);
    cache.store('/a', opts(), ['a'], 8);
    now += 1;
    cache.store('/b', opts(), ['b'], 8);
    now += 1;
    cache.store('/c', opts(), ['c'], 8);
    expect(cache.size).toBe(2);
    expect(cache.lookup('/a', opts()).hit).toBe(false);
    expect(cache.lookup('/c', opts()).hit).toBe(true);
  });

  it('invalidate(prefix) 同趟清理其它根的过期条目', () => {
    let now = 0;
    const cache = new WorkspaceWalkCache<string[]>({ ttlMs: 1000, maxEntries: 8, maxBytes: 1 << 20 }, () => now);
    cache.store('/w/a', opts(), ['x'], 8);
    now = 500;
    cache.store('/w/b', opts(), ['y'], 8);
    now = 1001;
    // info '/w/a' 已过期（age 1001）、'/w/b' 未过期（age 501）；失效前缀与两者都不匹配
    cache.invalidate('/w/c');
    expect(cache.size).toBe(1);
    expect(cache.lookup('/w/b', opts()).hit).toBe(true);
  });

  it('同目录迁移不重建，已有缓存继续命中', () => {
    const cache = new WorkspaceWalkCache<string[]>(undefined, () => 0);
    cache.store('/w', opts(), ['x'], 8);
    const generation = cache.generation;

    const same = cache.rebaseRoot('/w/', '/w');

    expect(same.rebuilt).toBe(false);
    expect(cache.generation).toBe(generation);
    expect(cache.lookup('/w', opts()).hit).toBe(true);
  });

  it('目录迁移丢弃旧根条目并换代，其它根不受影响', () => {
    const cache = new WorkspaceWalkCache<string[]>(undefined, () => 0);
    cache.store('/old', opts(), ['a'], 8);
    cache.store('/other', opts(), ['b'], 8);
    const generation = cache.generation;

    const result = cache.rebaseRoot('/old', '/new');

    expect(result).toEqual({ rebuilt: true, root: '/new', dropped: 1 });
    expect(cache.generation).toBe(generation + 1);
    expect(cache.lookup('/old', opts()).hit).toBe(false);
    expect(cache.lookup('/other', opts()).hit).toBe(true);
  });

  it('同一迁移只重建一次（恢复路径可逐轮调用）', () => {
    const cache = new WorkspaceWalkCache<string[]>(undefined, () => 0);
    cache.store('/old', opts(), ['a'], 8);

    expect(cache.rebaseRoot('/old', '/new').rebuilt).toBe(true);
    const generation = cache.generation;
    const again = cache.rebaseRoot('/old', '/new');

    expect(again.rebuilt).toBe(false);
    expect(cache.generation).toBe(generation);
  });

  it('gitignore 指纹参与缓存键分区', () => {
    const base = computeWalkCacheKey('/w', opts());
    expect(computeWalkCacheKey('/w', opts({ gitignoreSignature: 'rules-a' }))).not.toBe(base);
    expect(computeWalkCacheKey('/w', opts({ gitignoreSignature: 'rules-a' }))).toBe(
      computeWalkCacheKey('/w', opts({ gitignoreSignature: 'rules-a' })),
    );
  });

  it('截断标记与快照指纹随 store 保存并在 lookup 暴露', () => {
    const cache = new WorkspaceWalkCache<string[]>(undefined, () => 0);
    cache.store('/w', opts(), ['a'], 8, undefined, { truncated: true, fingerprint: 'fp-1' });
    const hit = cache.lookup('/w', opts());
    expect(hit.hit).toBe(true);
    expect(hit.truncated).toBe(true);
    expect(hit.fingerprint).toBe('fp-1');
  });

  it('replaceValue 原位替换值并刷新写入时间', () => {
    let now = 0;
    const cache = new WorkspaceWalkCache<string[]>({ ttlMs: 30_000, maxEntries: 8, maxBytes: 1 << 20 }, () => now);
    cache.store('/w', opts(), ['a'], 8, undefined, { fingerprint: 'fp-old' });
    now = 5000;
    expect(cache.replaceValue('/w', opts(), ['a', 'b'], 16, { fingerprint: 'fp-new' })).toBe(true);
    const hit = cache.lookup('/w', opts());
    expect(hit.value).toEqual(['a', 'b']);
    expect(hit.ageMs).toBe(0);
    expect(hit.fingerprint).toBe('fp-new');
  });

  it('deleteEntry 精确删除单条且 markStale 仅换代不清条目', () => {
    const cache = new WorkspaceWalkCache<string[]>(undefined, () => 0);
    cache.store('/w/a', opts(), ['x'], 8);
    cache.store('/w/b', opts(), ['y'], 8);
    expect(cache.deleteEntry('/w/a', opts())).toBe(true);
    expect(cache.lookup('/w/a', opts()).hit).toBe(false);
    expect(cache.lookup('/w/b', opts()).hit).toBe(true);

    const generation = cache.generation;
    cache.markStale();
    expect(cache.generation).toBe(generation + 1);
    // info 条目保留，但旧代际写入被拒绝
    expect(cache.lookup('/w/b', opts()).hit).toBe(true);
    cache.store('/w/c', opts(), ['z'], 8, generation);
    expect(cache.lookup('/w/c', opts()).hit).toBe(false);
  });
});
