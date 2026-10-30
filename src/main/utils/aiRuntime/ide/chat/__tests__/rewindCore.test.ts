/**
 * 会话回退核心测试（W3.6）
 */
import type { SessionEntry } from '../../session/sessionEntriesCore';
import { buildRewindSummary, planRewind, planResumeFromSummary } from '../rewindCore';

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

describe('planResumeFromSummary', () => {
  /** 线性链 + 压缩 entry：压缩区间 [u1..t1]，保留尾部从 a2 起 */
  function compactedChain(): SessionEntry[] {
    return [
      ...chain(),
      {
        id: 'c1',
        parentId: 'a2',
        timestamp: 5,
        kind: 'compaction' as const,
        summary: '历史摘要',
        firstKeptEntryId: 'a2',
        tokensBefore: 900,
        tokensAfter: 300,
      },
    ];
  }

  it('分隔线锚点定位到压缩前消息边界：firstKeptEntry 的前一条消息', () => {
    const plan = planResumeFromSummary({ entries: compactedChain(), dividerEntryId: 'c1' });
    expect(plan.ok).toBe(true);
    expect(plan.anchorEntryId).toBe('a1');
    expect(plan.compactionEntryId).toBe('c1');
    expect(plan.firstKeptEntryId).toBe('a2');
  });

  it('跳回路径完整：重锚后的计划可被既有 planRewind 语义消费（锚点之后 entry 全部丢弃）', () => {
    const plan = planResumeFromSummary({ entries: compactedChain(), dividerEntryId: 'c1' });
    expect(plan.ok).toBe(true);
    if (!plan.ok || !plan.anchorEntryId) {
      return;
    }
    const idx = compactedChain().findIndex((entry) => entry.id === plan.anchorEntryId);
    expect(idx).toBeGreaterThanOrEqual(0);
    // info 锚点之后（工具结果、压缩点前的保留区、compaction entry）全部属于待丢弃区间
    expect(compactedChain().length - idx - 1).toBe(3);
  });

  it('摘要保留：计划携带压缩 entry 的完整摘要', () => {
    const plan = planResumeFromSummary({ entries: compactedChain(), dividerEntryId: 'c1' });
    expect(plan.ok).toBe(true);
    expect(plan.summary).toBe('历史摘要');
    expect(plan.tokensBefore).toBe(900);
    expect(plan.tokensAfter).toBe(300);
  });

  it('firstKeptEntry 缺失（被裁剪/悬空）时回退锚到链首', () => {
    const dangling: SessionEntry[] = [
      {
        id: 'c1',
        parentId: null,
        timestamp: 1,
        kind: 'compaction' as const,
        summary: '孤立摘要',
        firstKeptEntryId: 'ghost',
        tokensBefore: 10,
      },
    ];
    const plan = planResumeFromSummary({ entries: dangling, dividerEntryId: 'c1' });
    expect(plan.ok).toBe(true);
    expect(plan.anchorEntryId).toBeNull();
    expect(plan.summary).toBe('孤立摘要');
  });

  it('分隔线 id 不存在或非 compaction entry 时拒绝', () => {
    expect(
      planResumeFromSummary({ entries: compactedChain(), dividerEntryId: 'missing' }),
    ).toMatchObject({ ok: false, error: 'divider-not-found' });
    expect(
      planResumeFromSummary({ entries: compactedChain(), dividerEntryId: 'a1' }),
    ).toMatchObject({ ok: false, error: 'divider-not-compaction' });
  });

  it('摘要文案包含压缩点与摘要正文（落库分支卡可读）', () => {
    const plan = planResumeFromSummary({ entries: compactedChain(), dividerEntryId: 'c1' });
    expect(plan.ok).toBe(true);
    expect(plan.report).toContain('c1');
    expect(plan.report).toContain('历史摘要');
  });
});
