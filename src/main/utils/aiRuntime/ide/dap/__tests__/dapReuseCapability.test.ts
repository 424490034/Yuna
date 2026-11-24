/**
 * DAP 会话复用能力探测单测：版本令牌、有界缓存、声明/观测优先级
 *
 * @jest-environment node
 */

import {
  DapReuseCapabilityCache,
  DapReuseCapabilityRegistry,
  buildDapReuseCacheKey,
  probeDapCommandVersionToken,
} from '../dapReuseCapability';

describe('DapReuseCapabilityCache', () => {
  it('按版本令牌读取，版本变化即失效', () => {
    const cache = new DapReuseCapabilityCache();
    cache.set('k', 'v1', false);
    expect(cache.get('k', 'v1')).toBe(false);
    expect(cache.get('k', 'v2')).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it('有界缓存淘汰最久未使用条目', () => {
    const cache = new DapReuseCapabilityCache({ maxEntries: 2 });
    cache.set('a', 'v1', true);
    cache.set('b', 'v1', true);
    cache.set('c', 'v1', true);
    expect(cache.size()).toBe(2);
    expect(cache.get('a', 'v1')).toBeUndefined();
    expect(cache.get('b', 'v1')).toBe(true);
    expect(cache.get('c', 'v1')).toBe(true);
  });

  it('读取会刷新使用顺序', () => {
    const cache = new DapReuseCapabilityCache({ maxEntries: 2 });
    cache.set('a', 'v1', true);
    cache.set('b', 'v1', true);
    expect(cache.get('a', 'v1')).toBe(true);
    cache.set('c', 'v1', true);
    expect(cache.get('a', 'v1')).toBe(true);
    expect(cache.get('b', 'v1')).toBeUndefined();
  });

  it('可按键显式失效', () => {
    const cache = new DapReuseCapabilityCache();
    cache.set('k', 'v1', true);
    cache.invalidate('k');
    expect(cache.size()).toBe(0);
    expect(cache.get('k', 'v1')).toBeUndefined();
  });

  it('超过存活时长后条目自动失效', () => {
    const now = { value: 1_000 };
    const cache = new DapReuseCapabilityCache({ ttlMs: 1_000, now: () => now.value });
    cache.set('k', 'v1', true);
    now.value += 999;
    expect(cache.get('k', 'v1')).toBe(true);
    now.value += 1;
    expect(cache.get('k', 'v1')).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it('TTL 为 0 时条目不过期', () => {
    const now = { value: 1_000 };
    const cache = new DapReuseCapabilityCache({ ttlMs: 0, now: () => now.value });
    cache.set('k', 'v1', false);
    now.value += 10 * 60_000;
    expect(cache.get('k', 'v1')).toBe(false);
  });

  it('运行期收缩容量时淘汰最久未使用条目', () => {
    const cache = new DapReuseCapabilityCache({ maxEntries: 3 });
    cache.set('a', 'v1', true);
    cache.set('b', 'v1', true);
    cache.set('c', 'v1', true);
    cache.configure({ maxEntries: 1 });
    expect(cache.size()).toBe(1);
    expect(cache.get('c', 'v1')).toBe(true);
    expect(cache.get('a', 'v1')).toBeUndefined();
  });
});

describe('buildDapReuseCacheKey', () => {
  it('统一斜杠并在 Windows 下忽略大小写', () => {
    const upper = buildDapReuseCacheKey('debugpy', 'C:\\Python\\python.exe');
    const lower = buildDapReuseCacheKey('debugpy', 'c:/python/python.exe');
    expect(upper).toBe(lower);
    expect(upper).toContain('debugpy');
  });
});

describe('probeDapCommandVersionToken', () => {
  it('命令缺失返回 missing', () => {
    expect(probeDapCommandVersionToken('D:/not-exists/never.exe')).toBe('missing');
  });

  it('命令存在返回包含修改时间与大小的令牌', () => {
    const token = probeDapCommandVersionToken(process.execPath);
    expect(token).not.toBe('missing');
    expect(token).toContain(':');
  });
});

describe('DapReuseCapabilityRegistry', () => {
  it('无观测结果时采用适配器显式声明', () => {
    const registry = new DapReuseCapabilityRegistry();
    const declared = registry.probe({
      adapterId: 'debugpy',
      commandPath: process.execPath,
      declared: true,
      versionToken: 'v1',
    });
    expect(declared.supported).toBe(true);
    expect(declared.source).toBe('declared');
  });

  it('真实观测结果优先于静态声明，避免同版本反复试探', () => {
    const registry = new DapReuseCapabilityRegistry();
    const base = registry.probe({
      adapterId: 'debugpy',
      commandPath: process.execPath,
      declared: true,
      versionToken: 'v1',
    });
    registry.record({ cacheKey: base.cacheKey, versionToken: 'v1', supported: false });
    const observed = registry.probe({
      adapterId: 'debugpy',
      commandPath: process.execPath,
      declared: true,
      versionToken: 'v1',
    });
    expect(observed.supported).toBe(false);
    expect(observed.source).toBe('cached');
  });

  it('未知内置适配器默认不复用，未知自定义适配器默认复用', () => {
    const registry = new DapReuseCapabilityRegistry();
    const builtin = registry.probe({
      adapterId: 'debugpy',
      commandPath: process.execPath,
      versionToken: 'v1',
    });
    expect(builtin.supported).toBe(false);
    expect(builtin.source).toBe('default');
    const custom = registry.probe({
      adapterId: 'custom',
      commandPath: process.execPath,
      custom: true,
      versionToken: 'v1',
    });
    expect(custom.supported).toBe(true);
    expect(custom.source).toBe('default');
  });

  it('观测结果进入缓存并覆盖默认值', () => {
    const registry = new DapReuseCapabilityRegistry();
    const base = registry.probe({
      adapterId: 'custom',
      commandPath: process.execPath,
      custom: true,
      versionToken: 'v1',
    });
    registry.record({
      cacheKey: base.cacheKey,
      versionToken: base.versionToken,
      supported: false,
    });
    const cached = registry.probe({
      adapterId: 'custom',
      commandPath: process.execPath,
      custom: true,
      versionToken: 'v1',
    });
    expect(cached.supported).toBe(false);
    expect(cached.source).toBe('cached');
  });

  it('版本变化后观测结果失效，回落到默认能力', () => {
    const registry = new DapReuseCapabilityRegistry();
    const base = registry.probe({
      adapterId: 'custom',
      commandPath: process.execPath,
      custom: true,
      versionToken: 'v1',
    });
    registry.record({
      cacheKey: base.cacheKey,
      versionToken: 'v1',
      supported: false,
    });
    const next = registry.probe({
      adapterId: 'custom',
      commandPath: process.execPath,
      custom: true,
      versionToken: 'v2',
    });
    expect(next.supported).toBe(true);
    expect(next.source).toBe('default');
  });

  it('运行期配置容量后缓存条目有界', () => {
    const registry = new DapReuseCapabilityRegistry();
    const first = registry.probe({
      adapterId: 'adapter-a',
      commandPath: process.execPath,
      custom: true,
      versionToken: 'v1',
    });
    registry.record({ cacheKey: first.cacheKey, versionToken: 'v1', supported: true });
    const second = registry.probe({
      adapterId: 'adapter-b',
      commandPath: process.execPath,
      custom: true,
      versionToken: 'v1',
    });
    registry.record({ cacheKey: second.cacheKey, versionToken: 'v1', supported: true });
    expect(registry.size()).toBe(2);
    registry.configure({ maxEntries: 1 });
    expect(registry.size()).toBe(1);
    const cached = registry.probe({
      adapterId: 'adapter-b',
      commandPath: process.execPath,
      custom: true,
      versionToken: 'v1',
    });
    expect(cached.source).toBe('cached');
    expect(cached.supported).toBe(true);
  });
});
