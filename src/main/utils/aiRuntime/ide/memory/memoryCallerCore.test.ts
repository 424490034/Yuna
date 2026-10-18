import { resolveMemoryCaller, type MemoryCallerRegistry } from './memoryCallerCore';

/** 注册表桩：给定 id 集合 */
function makeRegistry(ids: string[]): MemoryCallerRegistry {
  const set = new Set(ids);
  return { get: (id) => (set.has(id) ? { id } : undefined) };
}

describe('resolveMemoryCaller', () => {
  it('已绑定命中', () => {
    expect(resolveMemoryCaller({ agentId: 'a' }, makeRegistry(['a']))).toEqual({ kind: 'bound', agentId: 'a' });
  });

  it('具名但已消失 → stale-named（绝不回退 legacy）', () => {
    expect(resolveMemoryCaller({ agentId: 'gone' }, makeRegistry(['a']))).toEqual({
      kind: 'stale-named',
      agentId: 'gone',
    });
  });

  it('无绑定 → legacy', () => {
    expect(resolveMemoryCaller(undefined, makeRegistry(['a']))).toEqual({ kind: 'legacy' });
    expect(resolveMemoryCaller({}, makeRegistry(['a']))).toEqual({ kind: 'legacy' });
  });

  it('aliasOf 子代理解引用到真实 id', () => {
    expect(resolveMemoryCaller({ agentId: 'alias', aliasOf: 'real' }, makeRegistry(['real']))).toEqual({
      kind: 'bound',
      agentId: 'real',
    });
  });

  it('aliasOf 解引用后消失 → stale-named（指向别名目标）', () => {
    expect(resolveMemoryCaller({ agentId: 'alias', aliasOf: 'real' }, makeRegistry([]))).toEqual({
      kind: 'stale-named',
      agentId: 'real',
    });
  });
});
