// info ideToolDefCache 单测：工具定义层缓存（omp createTools 每会话构建一次语义映射）
// info 同线程同指纹复用同一产物对象、指纹变更重建、线程隔离、手动清理、容量淘汰

import {
  IDE_TOOL_DEF_CACHE_MAX_ENTRIES,
  clearIdeToolDefCaches,
  getThreadIdeToolDefCache,
} from '../ideToolDefCache';

describe('ideToolDefCache', () => {
  beforeEach(() => {
    clearIdeToolDefCaches();
  });

  it('同线程同指纹复用同一缓存产物（工厂仅调用一次）', () => {
    const build = jest.fn(() => ({ description: 'd', inputSchema: { type: 'object' } }));
    const first = getThreadIdeToolDefCache('t1', 'fp-a').get('read_file', build);
    const second = getThreadIdeToolDefCache('t1', 'fp-a').get('read_file', build);
    expect(build).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  it('指纹变更时重建（不返回旧指纹产物）', () => {
    const build = jest.fn(() => ({ description: 'd' }));
    const first = getThreadIdeToolDefCache('t1', 'fp-a').get('read_file', build);
    const second = getThreadIdeToolDefCache('t1', 'fp-b').get('read_file', build);
    expect(build).toHaveBeenCalledTimes(2);
    expect(second).not.toBe(first);
  });

  it('不同线程之间互相隔离', () => {
    const buildA = jest.fn(() => ({ description: 'a' }));
    const buildB = jest.fn(() => ({ description: 'b' }));
    const a = getThreadIdeToolDefCache('t1', 'fp').get('glob', buildA);
    const b = getThreadIdeToolDefCache('t2', 'fp').get('glob', buildB);
    expect(a).not.toBe(b);
    expect(buildA).toHaveBeenCalledTimes(1);
    expect(buildB).toHaveBeenCalledTimes(1);
  });

  it('clearIdeToolDefCaches 后下次取用重建', () => {
    const build = jest.fn(() => ({ description: 'd' }));
    getThreadIdeToolDefCache('t1', 'fp').get('grep', build);
    clearIdeToolDefCaches();
    getThreadIdeToolDefCache('t1', 'fp').get('grep', build);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('超过容量上限时淘汰最旧缓存（重新取用触发重建）', () => {
    getThreadIdeToolDefCache('t-old', 'fp-old').get('x', () => ({ description: 'old' }));
    for (let i = 0; i < IDE_TOOL_DEF_CACHE_MAX_ENTRIES - 1; i += 1) {
      getThreadIdeToolDefCache(`t-${i}`, 'fp').get('x', () => ({ description: `d${i}` }));
    }
    // info 插满容量后再插一条：最旧（t-old）被淘汰
    getThreadIdeToolDefCache('t-newest', 'fp-newest').get('x', () => ({ description: 'newest' }));
    const rebuilt = jest.fn(() => ({ description: 'rebuilt' }));
    getThreadIdeToolDefCache('t-old', 'fp-old').get('x', rebuilt);
    expect(rebuilt).toHaveBeenCalledTimes(1);
  });

  it('命中刷新 LRU 次序：近期访问的旧条目免于淘汰', () => {
    getThreadIdeToolDefCache('t-keep', 'fp-keep').get('x', () => ({ description: 'keep' }));
    for (let i = 0; i < IDE_TOOL_DEF_CACHE_MAX_ENTRIES - 1; i += 1) {
      getThreadIdeToolDefCache(`t-fill-${i}`, 'fp').get('x', () => ({ description: `f${i}` }));
    }
    // info 插满后回访最旧条目（touch 移到队尾），再插新条目：应淘汰第二旧（t-fill-0）而非被回访条目
    getThreadIdeToolDefCache('t-keep', 'fp-keep').get('x', () => ({ description: 'keep' }));
    getThreadIdeToolDefCache('t-new', 'fp-new').get('x', () => ({ description: 'new' }));
    const keepBuild = jest.fn(() => ({ description: 'rebuilt' }));
    getThreadIdeToolDefCache('t-keep', 'fp-keep').get('x', keepBuild);
    expect(keepBuild).not.toHaveBeenCalled();
    const evictedBuild = jest.fn(() => ({ description: 'rebuilt' }));
    getThreadIdeToolDefCache('t-fill-0', 'fp').get('x', evictedBuild);
    expect(evictedBuild).toHaveBeenCalledTimes(1);
  });

  it('同一缓存内不同工具键位互相独立', () => {
    const cache = getThreadIdeToolDefCache('t1', 'fp');
    const defA = cache.get('glob', () => ({ description: 'glob-def' }));
    const defB = cache.get('grep', () => ({ description: 'grep-def' }));
    expect(defA).not.toBe(defB);
    expect(cache.get('glob', () => ({ description: 'ignored' }))).toBe(defA);
  });
});
