/**
 * schedulerCore 单测：时刻归一、触发点计算、每日上限、补跑与结果收敛。
 */

import {
  MAX_RECENT_RUNS,
  appendRecentRun,
  dayKeyOf,
  evaluateTaskDue,
  latestDueOccurrence,
  nextOccurrence,
  normalizeTimes,
  resolveRunOutcome,
  rollDayCount,
  startOfLocalDay,
} from '../schedulerCore';
import type { SchedulerRunRecord, SchedulerTask } from '../schedulerTypes';

/** 构造本地时间戳 */
function at(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): number {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

/** 构造任务 */
function makeTask(patch: Partial<SchedulerTask> = {}): SchedulerTask {
  return {
    id: 'sch.test',
    name: '测试任务',
    enabled: true,
    times: ['10:00'],
    sites: ['zhihu-hot'],
    pushTarget: null,
    threadId: null,
    lastRunAt: null,
    lastDayKey: null,
    lastDayCount: 0,
    lastStatus: null,
    lastError: null,
    lastResultText: null,
    recentRuns: [],
    createdAt: at(2026, 11, 3, 8, 0),
    updatedAt: at(2026, 11, 3, 8, 0),
    ...patch,
  };
}

/** 构造运行记录 */
function makeRecord(startedAt: number): SchedulerRunRecord {
  return {
    startedAt,
    finishedAt: startedAt + 1000,
    status: 'completed',
    error: null,
    pushStatus: 'none',
    pushError: null,
    textPreview: 'ok',
  };
}

describe('normalizeTimes', () => {
  it('过滤非法值、去重并升序', () => {
    expect(normalizeTimes(['15:00', 'bad', '10:00', '10:00', '23:59'])).toEqual([
      '10:00',
      '15:00',
      '23:59',
    ]);
  });

  it('超过每日上限时截断为 3 个', () => {
    expect(normalizeTimes(['09:00', '12:00', '18:00', '21:00'])).toHaveLength(3);
  });

  it('非数组返回空数组', () => {
    expect(normalizeTimes(undefined)).toEqual([]);
    expect(normalizeTimes('10:00')).toEqual([]);
  });
});

describe('dayKeyOf', () => {
  it('输出本地日期键', () => {
    expect(dayKeyOf(at(2026, 11, 3, 23, 59))).toBe('2026-11-03');
  });
});

describe('nextOccurrence', () => {
  it('返回当日未到的最近时刻', () => {
    expect(nextOccurrence(['10:00', '15:00'], at(2026, 11, 3, 9, 0))).toBe(
      at(2026, 11, 3, 10, 0),
    );
  });

  it('当日时刻已过时返回次日最近时刻', () => {
    expect(nextOccurrence(['10:00', '15:00'], at(2026, 11, 3, 16, 0))).toBe(
      at(2026, 11, 4, 10, 0),
    );
  });

  it('空时刻返回 null', () => {
    expect(nextOccurrence([], at(2026, 11, 3, 9, 0))).toBeNull();
  });
});

describe('latestDueOccurrence', () => {
  it('返回当日已到的最近时刻', () => {
    expect(latestDueOccurrence(['10:00', '15:00'], at(2026, 11, 3, 16, 0))).toBe(
      at(2026, 11, 3, 15, 0),
    );
  });

  it('当日尚未到点时回看昨日', () => {
    expect(latestDueOccurrence(['10:00'], at(2026, 11, 3, 9, 0))).toBe(
      at(2026, 11, 2, 10, 0),
    );
  });
});

describe('evaluateTaskDue', () => {
  it('禁用任务不执行', () => {
    const decision = evaluateTaskDue(
      makeTask({ enabled: false }),
      at(2026, 11, 3, 10, 5),
    );
    expect(decision).toEqual({
      run: false,
      occurrence: null,
      reason: 'disabled',
    });
  });

  it('无合法时刻不执行', () => {
    const decision = evaluateTaskDue(
      makeTask({ times: [] }),
      at(2026, 11, 3, 10, 5),
    );
    expect(decision.reason).toBe('empty-times');
  });

  it('达到每日上限不执行', () => {
    const decision = evaluateTaskDue(
      makeTask({
        times: ['10:00', '15:00'],
        lastDayKey: dayKeyOf(at(2026, 11, 3, 9, 0)),
        lastDayCount: 2,
        lastRunAt: at(2026, 11, 3, 10, 0),
      }),
      at(2026, 11, 3, 15, 30),
    );
    expect(decision.reason).toBe('daily-cap');
  });

  it('到点且未执行过时命中', () => {
    const decision = evaluateTaskDue(
      makeTask({ lastRunAt: at(2026, 11, 2, 10, 0) }),
      at(2026, 11, 3, 10, 0),
    );
    expect(decision).toEqual({
      run: true,
      occurrence: at(2026, 11, 3, 10, 0),
      reason: 'ok',
    });
  });

  it('同一触发点不重复执行', () => {
    const decision = evaluateTaskDue(
      makeTask({ lastRunAt: at(2026, 11, 3, 10, 0) }),
      at(2026, 11, 3, 10, 0) + 30 * 1000,
    );
    expect(decision.reason).toBe('not-due');
  });

  it('应用停机后补跑一次（最近触发点晚于上次运行）', () => {
    const decision = evaluateTaskDue(
      makeTask({ lastRunAt: at(2026, 11, 1, 10, 0) }),
      at(2026, 11, 3, 9, 0),
    );
    expect(decision.run).toBe(true);
    expect(decision.occurrence).toBe(at(2026, 11, 2, 10, 0));
  });
});

describe('rollDayCount', () => {
  it('同日累加', () => {
    const task = makeTask({
      lastDayKey: dayKeyOf(at(2026, 11, 3, 9, 0)),
      lastDayCount: 1,
    });
    expect(rollDayCount(task, at(2026, 11, 3, 15, 0))).toEqual({
      lastDayKey: '2026-11-03',
      lastDayCount: 2,
    });
  });

  it('跨天重置为 1', () => {
    const task = makeTask({
      lastDayKey: '2026-11-02',
      lastDayCount: 3,
    });
    expect(rollDayCount(task, at(2026, 11, 3, 9, 0))).toEqual({
      lastDayKey: '2026-11-03',
      lastDayCount: 1,
    });
  });
});

describe('resolveRunOutcome', () => {
  it('成功返回完成状态与摘要', () => {
    expect(resolveRunOutcome({ ok: true, text: '  日报正文  ' })).toEqual({
      status: 'completed',
      error: null,
      textPreview: '日报正文',
    });
  });

  it('超时返回失败与超时文案', () => {
    expect(
      resolveRunOutcome({ ok: false, text: '', timedOut: true }),
    ).toEqual({
      status: 'failed',
      error: '运行超时',
      textPreview: '',
    });
  });

  it('失败保留错误信息并截断长文本', () => {
    const outcome = resolveRunOutcome({
      ok: false,
      text: 'x'.repeat(300),
      error: '网络错误',
    });
    expect(outcome.status).toBe('failed');
    expect(outcome.error).toBe('网络错误');
    expect(outcome.textPreview.endsWith('…')).toBe(true);
    expect(outcome.textPreview.length).toBeLessThanOrEqual(201);
  });
});

describe('appendRecentRun', () => {
  it('新记录置顶并裁剪到上限', () => {
    const existing = Array.from({ length: MAX_RECENT_RUNS }, (_, index) =>
      makeRecord(index),
    );
    const next = appendRecentRun(existing, makeRecord(99));
    expect(next).toHaveLength(MAX_RECENT_RUNS);
    expect(next[0].startedAt).toBe(99);
  });
});

describe('startOfLocalDay', () => {
  it('返回本地零点', () => {
    expect(startOfLocalDay(at(2026, 11, 3, 18, 30))).toBe(
      at(2026, 11, 3, 0, 0),
    );
  });
});
