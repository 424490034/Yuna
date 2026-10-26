/**
 * 会话回退核心测试（W3.6）
 */
import type { SessionEntry } from '../../session/sessionEntriesCore';
import { buildRewindSummary, planRewind } from '../rewindCore';

/** 线性会话：user → assistant(tool call) → tool result → assistant */
function chain(): SessionEntry[] {
  return [
    { id: 'u1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '查一下' },
    { id: 'a1', parentId: 'u1', timestamp: 2, kind: 'message', role: 'assistant', content: '执行' },
    {
      id: 't1',
      parentId: 'a1',
      timestamp: 3,
      kind: 'message',
      role: 'tool',
      content: JSON.stringify({ toolCallId: 'call-1' }),
    },
    { id: 'a2', parentId: 't1', timestamp: 4, kind: 'message', role: 'assistant', content: '完成' },
  ];
}

describe('planRewind', () => {
  it('回退到 assistant：丢弃其后 entry', () => {
    const plan = planRewind({ entries: chain(), targetEntryId: 'a1' });
    expect(plan.ok).toBe(true);
    expect(plan.anchorEntryId).toBe('a1');
    expect(plan.droppedCount).toBe(2);
    expect(plan.report).toContain('丢弃后续 2 条');
  });

  it('回退到工具结果：锚点提升到所属 assistant 并保留 sibling 调用', () => {
    const plan = planRewind({ entries: chain(), targetEntryId: 't1' });
    expect(plan.ok).toBe(true);
    expect(plan.anchorEntryId).toBe('a1');
    expect(plan.reattachedToolCallIds).toEqual(['call-1']);
  });

  it('计划携带同批 sibling 工具结果 entry（供落库重挂）', () => {
    const plan = planRewind({ entries: chain(), targetEntryId: 't1' });
    expect(plan.ok).toBe(true);
    expect(plan.reattachedEntries?.map((entry) => entry.id)).toEqual(['t1']);
  });

  it('回退到 assistant：其后同批工具结果 entry 一并进入重挂清单', () => {
    const plan = planRewind({ entries: chain(), targetEntryId: 'a1' });
    expect(plan.ok).toBe(true);
    expect(plan.reattachedEntries?.map((entry) => entry.id)).toEqual(['t1']);
  });

  it('锚点后无工具结果时重挂清单为空', () => {
    const plan = planRewind({ entries: chain(), targetEntryId: 'a2' });
    expect(plan.ok).toBe(true);
    expect(plan.reattachedEntries).toEqual([]);
  });

  it('目标不存在或非消息 entry 时拒绝', () => {
    expect(planRewind({ entries: chain(), targetEntryId: 'missing' })).toMatchObject({
      ok: false,
      error: 'target-not-found',
    });
    const withCompaction = [
      ...chain(),
      {
        id: 'c1',
        parentId: 'a2',
        timestamp: 5,
        kind: 'compaction' as const,
        summary: 's',
        firstKeptEntryId: 'a1',
        tokensBefore: 10,
      },
    ];
    expect(planRewind({ entries: withCompaction, targetEntryId: 'c1' })).toMatchObject({
      ok: false,
      error: 'target-not-message',
    });
  });

  it('摘要文案包含回退点与丢弃数量', () => {
    const plan = planRewind({ entries: chain(), targetEntryId: 'a1' });
    expect(buildRewindSummary(plan)).toContain('a1');
    expect(buildRewindSummary(plan)).toContain('2');
  });
});
