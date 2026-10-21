/**
 * threadRetentionCore 测试 — 线程保留与降级判定。
 */
import {
  THREAD_KEEP_FULL,
  planThreadDowngrade,
  selectThreadsToDowngrade,
} from '../threadRetentionCore';

describe('threadRetentionCore 线程保留判定', () => {
  it('线程数未超保留数时不降级', () => {
    const threads = [
      { id: 'a', updatedAt: 1, bytes: 10 },
      { id: 'b', updatedAt: 2, bytes: 10 },
    ];
    expect(selectThreadsToDowngrade(threads)).toEqual([]);
  });

  it('线程数超限时降级最旧线程', () => {
    const threads = Array.from({ length: THREAD_KEEP_FULL + 3 }, (_, i) => ({
      id: `t${i}`,
      updatedAt: i,
      bytes: 10,
    }));
    const victims = selectThreadsToDowngrade(threads);
    expect(victims).toHaveLength(3);
    expect(victims[0]).toBe('t0');
  });
});

describe('threadRetentionCore 降级计划', () => {
  it('体量未超限时不降级', () => {
    const plan = planThreadDowngrade('t1', [{ id: 'm1', role: 'user', contentLength: 10 }], 100);
    expect(plan.downgrade).toBe(false);
    expect(plan.downgradeIndexes).toEqual([]);
  });

  it('体量超限时按最旧优先降级（保留近期内容）', () => {
    const plan = planThreadDowngrade(
      't1',
      [
        { id: 'm1', role: 'user', contentLength: 9_000 },
        { id: 'm2', role: 'assistant', contentLength: 10_000 },
      ],
      20_000,
      15_000,
    );
    expect(plan.downgrade).toBe(true);
    expect(plan.downgradeIndexes).toEqual([0]);
  });

  it('保留消息骨架（条数与角色不变，降级仅替换正文）', () => {
    const plan = planThreadDowngrade(
      't1',
      [
        { id: 'm1', role: 'user', contentLength: 9_000 },
        { id: 'm2', role: 'assistant', contentLength: 10_000 },
      ],
      20_000,
      15_000,
    );
    expect(plan.archiveRelPath).toBe('.yuna/archives/t1.json');
    expect(plan.retainedChars).toBe(10_000);
  });

  it('降级计划覆盖全部消息时仍返回可恢复的归档路径', () => {
    const plan = planThreadDowngrade(
      't1',
      [{ id: 'm1', role: 'user', contentLength: 100 }],
      20_000,
      1,
    );
    expect(plan.downgrade).toBe(true);
    expect(plan.downgradeIndexes).toEqual([0]);
    expect(plan.archiveRelPath).toContain('t1');
  });
});
