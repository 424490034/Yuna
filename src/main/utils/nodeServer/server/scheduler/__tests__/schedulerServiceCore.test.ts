/**
 * schedulerServiceCore 单测：入参校验、任务构造、运行记账与视图派生。
 */

import {
  applyRunRecord,
  buildTaskFromInput,
  buildTaskView,
  validateTaskInput,
} from '../schedulerServiceCore';
import type {
  SchedulerRunRecord,
  SchedulerSiteId,
  SchedulerTask,
} from '../schedulerTypes';

/** 构造任务 */
function makeTask(patch: Partial<SchedulerTask> = {}): SchedulerTask {
  return {
    id: 'sch.old',
    name: '旧任务',
    enabled: true,
    times: ['10:00'],
    sites: ['zhihu-hot'],
    pushTarget: null,
    threadId: 'thread-old',
    lastRunAt: 100,
    lastDayKey: '2026-11-02',
    lastDayCount: 1,
    lastStatus: 'completed',
    lastError: null,
    lastResultText: '旧摘要',
    recentRuns: [],
    createdAt: 50,
    updatedAt: 100,
    ...patch,
  };
}

/** 构造运行记录 */
function makeRecord(patch: Partial<SchedulerRunRecord> = {}): SchedulerRunRecord {
  return {
    startedAt: 200,
    finishedAt: 300,
    status: 'completed',
    error: null,
    pushStatus: 'sent',
    pushError: null,
    textPreview: '新摘要',
    ...patch,
  };
}

describe('validateTaskInput', () => {
  it('拒绝空名称', () => {
    const result = validateTaskInput({ name: '  ', times: ['10:00'], sites: ['zhihu-hot'] });
    expect(result).toEqual({ ok: false, error: '任务名称不能为空' });
  });

  it('拒绝超长名称', () => {
    const result = validateTaskInput({
      name: 'x'.repeat(61),
      times: ['10:00'],
      sites: ['zhihu-hot'],
    });
    expect(result.ok).toBe(false);
  });

  it('拒绝无合法时刻', () => {
    const result = validateTaskInput({ name: '日报', times: ['25:00'], sites: ['zhihu-hot'] });
    expect(result.ok).toBe(false);
  });

  it('拒绝无站点', () => {
    const result = validateTaskInput({ name: '日报', times: ['10:00'], sites: [] });
    expect(result.ok).toBe(false);
  });

  it('拒绝非法推送目标', () => {
    const result = validateTaskInput({
      name: '日报',
      times: ['10:00'],
      sites: ['zhihu-hot'],
      pushTarget: { channelType: 'onebot', accountId: '', externalChatId: '' },
    });
    expect(result).toEqual({ ok: false, error: '推送目标不合法' });
  });

  it('规范化名称/时刻/站点/推送目标', () => {
    const result = validateTaskInput({
      name: '  日报  ',
      times: ['15:00', '10:00', '10:00'],
      sites: ['zhihu-hot', 'unknown', 'bilibili-hot'] as unknown as SchedulerSiteId[],
      pushTarget: { channelType: 'onebot', accountId: 'acc', externalChatId: 'group:1' },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.name).toBe('日报');
      expect(result.value.times).toEqual(['10:00', '15:00']);
      expect(result.value.sites).toEqual(['zhihu-hot', 'bilibili-hot']);
      expect(result.value.pushTarget).toEqual({
        channelType: 'onebot',
        accountId: 'acc',
        externalChatId: 'group:1',
      });
    }
  });
});

describe('buildTaskFromInput', () => {
  it('新建任务生成 id 并以当前时间为上次运行', () => {
    const task = buildTaskFromInput({
      input: { name: '日报', times: ['10:00'], sites: ['zhihu-hot'] },
      existing: null,
      value: { name: '日报', times: ['10:00'], sites: ['zhihu-hot'], pushTarget: null },
      now: 500,
    });
    expect(task.id.startsWith('sch.')).toBe(true);
    expect(task.createdAt).toBe(500);
    expect(task.lastRunAt).toBe(500);
    expect(task.threadId).toBeNull();
    expect(task.enabled).toBe(true);
  });

  it('更新任务保留 id/线程/上次运行与运行记录', () => {
    const existing = makeTask({ recentRuns: [makeRecord()] });
    const task = buildTaskFromInput({
      input: { id: 'sch.old', name: '新名', times: ['09:00'], sites: ['bilibili-hot'] },
      existing,
      value: { name: '新名', times: ['09:00'], sites: ['bilibili-hot'], pushTarget: null },
      now: 600,
    });
    expect(task.id).toBe('sch.old');
    expect(task.threadId).toBe('thread-old');
    expect(task.lastRunAt).toBe(100);
    expect(task.recentRuns).toHaveLength(1);
    expect(task.createdAt).toBe(50);
    expect(task.updatedAt).toBe(600);
  });
});

describe('applyRunRecord', () => {
  it('写入状态/摘要/当日计数与线程', () => {
    const task = makeTask();
    const next = applyRunRecord({
      task,
      record: makeRecord(),
      now: new Date(2026, 10, 3, 10, 0).getTime(),
      threadId: 'thread-new',
    });
    expect(next.lastStatus).toBe('completed');
    expect(next.lastResultText).toBe('新摘要');
    expect(next.lastDayKey).toBe('2026-11-03');
    expect(next.lastDayCount).toBe(1);
    expect(next.threadId).toBe('thread-new');
    expect(next.recentRuns).toHaveLength(1);
  });

  it('补跑按触发点日期记账', () => {
    const task = makeTask({ lastDayKey: '2026-11-01', lastDayCount: 1 });
    const next = applyRunRecord({
      task,
      record: makeRecord(),
      now: new Date(2026, 10, 3, 8, 0).getTime(),
      dayKey: '2026-11-02',
    });
    expect(next.lastDayKey).toBe('2026-11-02');
    expect(next.lastDayCount).toBe(1);
  });
});

describe('buildTaskView', () => {
  it('附带运行态与下次触发时间', () => {
    const task = makeTask({ times: ['10:00'] });
    const view = buildTaskView(task, new Date(2026, 10, 3, 9, 0).getTime(), true);
    expect(view.running).toBe(true);
    expect(view.nextRunAt).toBe(new Date(2026, 10, 3, 10, 0).getTime());
  });
});
