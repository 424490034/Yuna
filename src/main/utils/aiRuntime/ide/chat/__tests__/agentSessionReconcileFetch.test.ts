import {
  reconcileStaleEntriesOnFetch,
  type IdeAgentSessionEntry,
} from '../agentSessionCore';

/** 构造测试用会话条目（覆盖常用字段默认值） */
function makeEntry(
  overrides: Partial<IdeAgentSessionEntry> & { id: string; threadId?: string },
): IdeAgentSessionEntry {
  return {
    threadId: overrides.id,
    status: 'running',
    lastInputSummary: '',
    lastOutputSummary: '',
    lastResultSummary: '',
    lastError: null,
    startedAt: 1_000,
    updatedAt: 1_000,
    closedAt: null,
    ...overrides,
  };
}

/** reconcileStaleEntriesOnFetch：拉取时对账（活跃判定注入）收敛孤儿条目 */
describe('reconcileStaleEntriesOnFetch', () => {
  const NOW = 9_000;

  it('running 条目非活跃时收敛为 failed', () => {
    const entries = {
      't-1': makeEntry({ id: 't-1', status: 'running' }),
    };
    const updates = reconcileStaleEntriesOnFetch(entries, () => false, NOW);
    expect(updates).toHaveLength(1);
    expect(updates[0].key).toBe('t-1');
    expect(updates[0].entry.status).toBe('failed');
    expect(updates[0].entry.lastError).toBe('检测到会话已中断（未发现活跃轮次）');
    expect(updates[0].entry.closedAt).toBe(NOW);
    expect(updates[0].entry.updatedAt).toBe(NOW);
  });

  it('waiting_input 条目非活跃时收敛为 failed', () => {
    const entries = {
      't-2': makeEntry({ id: 't-2', status: 'waiting_input' }),
    };
    const updates = reconcileStaleEntriesOnFetch(entries, () => false, NOW);
    expect(updates).toHaveLength(1);
    expect(updates[0].entry.status).toBe('failed');
    expect(updates[0].entry.closedAt).toBe(NOW);
  });

  it('running 条目仍活跃时不收敛（保留原条目）', () => {
    const original = makeEntry({ id: 't-3', status: 'running' });
    const entries = { 't-3': original };
    const updates = reconcileStaleEntriesOnFetch(entries, () => true, NOW);
    expect(updates).toHaveLength(0);
  });

  it('waiting_input 条目仍活跃时不收敛', () => {
    const entries = {
      't-4': makeEntry({ id: 't-4', status: 'waiting_input' }),
    };
    const updates = reconcileStaleEntriesOnFetch(
      entries,
      (threadId) => threadId === 't-4',
      NOW,
    );
    expect(updates).toHaveLength(0);
  });

  it('终态条目（completed/failed/stopped/closed）一律不动', () => {
    const entries = {
      a: makeEntry({ id: 'a', status: 'completed' }),
      b: makeEntry({ id: 'b', status: 'failed' }),
      c: makeEntry({ id: 'c', status: 'stopped' }),
      d: makeEntry({ id: 'd', status: 'closed' }),
    };
    const updates = reconcileStaleEntriesOnFetch(entries, () => false, NOW);
    expect(updates).toHaveLength(0);
  });

  it('混合场景仅返回变更项且不改动原对象', () => {
    const active = makeEntry({ id: 't-active', status: 'running' });
    const stale = makeEntry({ id: 't-stale', status: 'running' });
    const finished = makeEntry({ id: 't-finished', status: 'completed' });
    const entries = {
      't-active': active,
      't-stale': stale,
      't-finished': finished,
    };
    const updates = reconcileStaleEntriesOnFetch(
      entries,
      (threadId) => threadId === 't-active',
      NOW,
    );
    expect(updates).toHaveLength(1);
    expect(updates[0].key).toBe('t-stale');
    // info 纯函数约束：不改动入参对象
    expect(stale.status).toBe('running');
    expect(stale.closedAt).toBeNull();
    expect(updates[0].entry.threadId).toBe('t-stale');
    expect(updates[0].entry.startedAt).toBe(stale.startedAt);
  });

  it('空条目表返回空数组', () => {
    const updates = reconcileStaleEntriesOnFetch({}, () => false, NOW);
    expect(updates).toEqual([]);
  });

  it('活跃判定按条目 threadId 逐条查询', () => {
    const entries = {
      't-x': makeEntry({ id: 't-x', status: 'running' }),
      't-y': makeEntry({ id: 't-y', status: 'running' }),
    };
    const queried: string[] = [];
    reconcileStaleEntriesOnFetch(entries, (threadId) => {
      queried.push(threadId);
      return false;
    }, NOW);
    expect(queried).toEqual(['t-x', 't-y']);
  });
});
