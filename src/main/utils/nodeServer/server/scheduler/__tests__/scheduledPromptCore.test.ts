/**
 * scheduledPromptCore 单测：时长/时钟/额度解析、跨天顺延、取消、列表与忙时退避。
 */

import {
  applyScheduledPromptResult,
  applyScheduledPromptRetry,
  cancelScheduledPrompt,
  evaluateScheduledPromptDue,
  listScheduledPrompts,
  parseClockMinuteOfDay,
  parseDurationMs,
  parseScheduledWhen,
} from '../scheduledPromptCore';
import type {
  ScheduledPromptTask,
  ScheduledPromptUsageSnapshot,
} from '../scheduledPromptTypes';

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

/** 构造定时提示任务 */
function makeTask(patch: Partial<ScheduledPromptTask> = {}): ScheduledPromptTask {
  return {
    id: 'spr.test',
    kind: 'prompt',
    prompt: '提醒我休息',
    source: 'clock',
    expression: '10:00',
    dueAt: at(2026, 11, 3, 10, 0),
    status: 'pending',
    threadId: null,
    attemptCount: 0,
    lastAttemptAt: null,
    lastError: null,
    deliveredAt: null,
    createdAt: at(2026, 11, 3, 8, 0),
    updatedAt: at(2026, 11, 3, 8, 0),
    ...patch,
  };
}

describe('parseDurationMs', () => {
  it('解析组合时长', () => {
    expect(parseDurationMs('2h30m')).toBe(2 * 3_600_000 + 30 * 60_000);
    expect(parseDurationMs('30m')).toBe(30 * 60_000);
    expect(parseDurationMs('45s')).toBe(45_000);
  });

  it('非法或非正时长返回 null', () => {
    expect(parseDurationMs('2h30')).toBeNull();
    expect(parseDurationMs('0m')).toBeNull();
    expect(parseDurationMs('soon')).toBeNull();
  });
});

describe('parseClockMinuteOfDay', () => {
  it('解析 24 小时制', () => {
    expect(parseClockMinuteOfDay('14:05')).toBe(14 * 60 + 5);
    expect(parseClockMinuteOfDay('7:30')).toBe(7 * 60 + 30);
  });

  it('解析 12 小时制', () => {
    expect(parseClockMinuteOfDay('7:30am')).toBe(7 * 60 + 30);
    expect(parseClockMinuteOfDay('12:00am')).toBe(0);
    expect(parseClockMinuteOfDay('12:30pm')).toBe(12 * 60 + 30);
  });

  it('越界时钟返回 null', () => {
    expect(parseClockMinuteOfDay('25:00')).toBeNull();
    expect(parseClockMinuteOfDay('13:00pm')).toBeNull();
  });
});

describe('parseScheduledWhen', () => {
  it('时钟未到时当日触发', () => {
    const now = at(2026, 11, 3, 9, 0);
    expect(parseScheduledWhen({ when: '14:05', now })).toEqual({
      ok: true,
      source: 'clock',
      dueAt: at(2026, 11, 3, 14, 5),
    });
  });

  it('时钟已过时顺延次日（跨天）', () => {
    const now = at(2026, 11, 3, 15, 0);
    expect(parseScheduledWhen({ when: '7:30am', now })).toEqual({
      ok: true,
      source: 'clock',
      dueAt: at(2026, 11, 4, 7, 30),
    });
  });

  it('时长按当前时间计算', () => {
    const now = at(2026, 11, 3, 9, 0);
    expect(parseScheduledWhen({ when: '2h30m', now })).toEqual({
      ok: true,
      source: 'duration',
      dueAt: now + 2 * 3_600_000 + 30 * 60_000,
    });
  });

  it('reset 取已耗尽窗口与 blockedUntil 的最晚值', () => {
    const now = at(2026, 11, 3, 9, 0);
    const usage: ScheduledPromptUsageSnapshot = {
      blockedUntil: now + 3_600_000,
      windows: [
        { id: 'w1', resetsAt: now + 3 * 3_600_000, exhausted: true },
        { id: 'w2', resetsAt: now + 2 * 3_600_000, exhausted: false },
      ],
    };
    expect(parseScheduledWhen({ when: 'reset', now, usage })).toEqual({
      ok: true,
      source: 'reset',
      dueAt: now + 3 * 3_600_000,
    });
  });

  it('无耗尽窗口时 reset 回退最近窗口', () => {
    const now = at(2026, 11, 3, 9, 0);
    const usage: ScheduledPromptUsageSnapshot = {
      blockedUntil: null,
      windows: [
        { id: 'w1', resetsAt: now + 4 * 3_600_000, exhausted: false },
        { id: 'w2', resetsAt: now + 2 * 3_600_000, exhausted: false },
      ],
    };
    expect(parseScheduledWhen({ when: 'reset', now, usage })).toEqual({
      ok: true,
      source: 'reset',
      dueAt: now + 2 * 3_600_000,
    });
  });

  it('limit 取最近额度边界', () => {
    const now = at(2026, 11, 3, 9, 0);
    const usage: ScheduledPromptUsageSnapshot = {
      blockedUntil: now + 3_600_000,
      windows: [{ id: 'w1', resetsAt: now + 2 * 3_600_000, exhausted: false }],
    };
    expect(parseScheduledWhen({ when: 'limit', now, usage })).toEqual({
      ok: true,
      source: 'limit',
      dueAt: now + 3_600_000,
    });
  });

  it('无额度数据时 reset/limit 返回明确错误', () => {
    const now = at(2026, 11, 3, 9, 0);
    expect(parseScheduledWhen({ when: 'reset', now, usage: null })).toEqual({
      ok: false,
      error: '当前没有可用的额度重置时间',
    });
    expect(parseScheduledWhen({ when: 'limit', now, usage: null })).toEqual({
      ok: false,
      error: '当前没有可用的额度边界时间',
    });
  });

  it('非法表达式返回错误', () => {
    const now = at(2026, 11, 3, 9, 0);
    expect(parseScheduledWhen({ when: 'later', now })).toEqual({
      ok: false,
      error: '无法识别的时间表达式：later',
    });
  });
});

describe('evaluateScheduledPromptDue', () => {
  it('未到点等待、非 pending 忽略', () => {
    const now = at(2026, 11, 3, 9, 0);
    expect(evaluateScheduledPromptDue(makeTask(), now, false)).toEqual({
      action: 'wait',
    });
    expect(
      evaluateScheduledPromptDue(makeTask({ status: 'cancelled' }), now, false),
    ).toEqual({ action: 'none' });
  });

  it('到点且空闲时投递', () => {
    const now = at(2026, 11, 3, 10, 0);
    expect(evaluateScheduledPromptDue(makeTask(), now, false)).toEqual({
      action: 'deliver',
    });
  });

  it('忙时按固定退避重试', () => {
    const now = at(2026, 11, 3, 10, 0);
    expect(evaluateScheduledPromptDue(makeTask(), now, true)).toEqual({
      action: 'retry',
      retryAt: now + 2_000,
    });
  });
});

describe('applyScheduledPromptRetry', () => {
  it('顺延 dueAt 并累加尝试次数', () => {
    const now = at(2026, 11, 3, 10, 0);
    const next = applyScheduledPromptRetry(makeTask(), now);
    expect(next.dueAt).toBe(now + 2_000);
    expect(next.attemptCount).toBe(1);
    expect(next.lastAttemptAt).toBe(now);
    expect(next.status).toBe('pending');
  });
});

describe('applyScheduledPromptResult', () => {
  it('成功置为已送达并记录线程', () => {
    const now = at(2026, 11, 3, 10, 1);
    const next = applyScheduledPromptResult({
      task: makeTask(),
      ok: true,
      now,
      threadId: 'thread-1',
    });
    expect(next.status).toBe('delivered');
    expect(next.deliveredAt).toBe(now);
    expect(next.threadId).toBe('thread-1');
    expect(next.lastError).toBeNull();
  });

  it('失败保留原因', () => {
    const next = applyScheduledPromptResult({
      task: makeTask(),
      ok: false,
      now: at(2026, 11, 3, 10, 1),
      error: '模型错误',
    });
    expect(next.status).toBe('failed');
    expect(next.lastError).toBe('模型错误');
  });
});

describe('cancelScheduledPrompt', () => {
  it('待执行任务取消后不再列出', () => {
    const now = at(2026, 11, 3, 9, 0);
    const cancelled = cancelScheduledPrompt(makeTask(), now);
    expect(cancelled.status).toBe('cancelled');
    expect(listScheduledPrompts([cancelled], now)).toEqual([]);
  });

  it('已结束任务保持原状态', () => {
    const delivered = makeTask({ status: 'delivered' });
    expect(cancelScheduledPrompt(delivered, Date.now())).toBe(delivered);
  });
});

describe('listScheduledPrompts', () => {
  it('按触发时间升序并计算剩余毫秒', () => {
    const now = at(2026, 11, 3, 9, 0);
    const views = listScheduledPrompts(
      [
        makeTask({ id: 'b', dueAt: now + 2 * 3_600_000 }),
        makeTask({ id: 'a', dueAt: now + 3_600_000 }),
        makeTask({ id: 'c', status: 'delivered' }),
      ],
      now,
    );
    expect(views.map((item) => item.id)).toEqual(['a', 'b']);
    expect(views[0].remainingMs).toBe(3_600_000);
  });
});
