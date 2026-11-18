/**
 * @jest-environment node
 */
// info 会话删除统计清理内核：按线程移除事件并把受影响小时标脏，供 rollup 重建

import { purgeSessionStats } from '../sessionStatsPurgeCore';
import type { IdeUsageEvent } from '../../chat/usageStatsService';
import { hourBucketOf } from '../usageRollupCore';
import { EMPTY_ROLLUP_STATE } from '../usageRollupStore';

/** 构造用量事件 */
function event(input: Partial<IdeUsageEvent> & { at: number; threadId?: string }): IdeUsageEvent {
  return { modelId: 'm', ...input };
}

/** 构造含脏标记的 rollup 状态 */
function stateWithDirty(dirtyHours: number[]) {
  return { rollups: {}, dirtyHours };
}

describe('purgeSessionStats 会话删除统计清理', () => {
  it('只移除目标线程事件，保留其他线程与无归属事件', () => {
    const events: IdeUsageEvent[] = [
      event({ at: 1000, threadId: 't-del' }),
      event({ at: 2000, threadId: 't-keep' }),
      event({ at: 3000 }),
      event({ at: 4000, threadId: 't-del', purpose: 'subagent' }),
      event({ at: 5000, threadId: 't-del', background: true }),
      event({ at: 6000, threadId: 't-del', purpose: 'team' }),
    ];
    const result = purgeSessionStats({
      tokenEvents: events,
      rollupState: EMPTY_ROLLUP_STATE,
      threadId: 't-del',
    });
    expect(result.removedEvents).toBe(4);
    expect(result.tokenEvents.map((item) => item.at)).toEqual([2000, 3000]);
    // info 子代理/后台/团队事件按父线程归集，删除会话时一并移除
    expect(result.tokenEvents.some((item) => item.threadId === 't-del')).toBe(false);
  });

  it('受影响小时按小时桶去重并标脏（同小时多事件只标一次）', () => {
    const base = hourBucketOf(1_000_000);
    const events: IdeUsageEvent[] = [
      event({ at: 1_000_000, threadId: 't-del' }),
      event({ at: 1_000_500, threadId: 't-del' }),
      event({ at: base + 60 * 60 * 1000 + 10, threadId: 't-del' }),
    ];
    const result = purgeSessionStats({
      tokenEvents: events,
      rollupState: stateWithDirty([]),
      threadId: 't-del',
    });
    expect(result.affectedHours).toEqual([base, base + 60 * 60 * 1000]);
    expect(result.rollupState.dirtyHours).toEqual([base, base + 60 * 60 * 1000]);
  });

  it('没有命中事件时不标脏且不改变原状态', () => {
    const events: IdeUsageEvent[] = [event({ at: 1000, threadId: 't-keep' })];
    const state = stateWithDirty([5000]);
    const result = purgeSessionStats({
      tokenEvents: events,
      rollupState: state,
      threadId: 't-none',
    });
    expect(result.removedEvents).toBe(0);
    expect(result.tokenEvents).toEqual(events);
    expect(result.affectedHours).toEqual([]);
    expect(result.rollupState).toBe(state);
  });

  it('空线程 id 视为无效清理，保留全部事件', () => {
    const events: IdeUsageEvent[] = [event({ at: 1000, threadId: '' }), event({ at: 2000 })];
    const result = purgeSessionStats({
      tokenEvents: events,
      rollupState: EMPTY_ROLLUP_STATE,
      threadId: '',
    });
    expect(result.removedEvents).toBe(0);
    expect(result.tokenEvents).toHaveLength(2);
  });

  it('重复标记的脏小时不重复追加', () => {
    const bucket = hourBucketOf(1_000_000);
    const events: IdeUsageEvent[] = [event({ at: 1_000_000, threadId: 't-del' })];
    const result = purgeSessionStats({
      tokenEvents: events,
      rollupState: stateWithDirty([bucket]),
      threadId: 't-del',
    });
    expect(result.rollupState.dirtyHours).toEqual([bucket]);
  });
});
