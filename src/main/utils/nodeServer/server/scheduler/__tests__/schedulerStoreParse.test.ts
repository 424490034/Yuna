/**
 * @jest-environment node
 */
// info 自主任务表行解析测试
// info 覆盖宽松 JSON 解析、非法值回退与行映射

import {
  parsePushTarget,
  parseRecentRuns,
  parseSites,
  rowToTask,
  type SchedulerTaskRow,
} from '../schedulerStoreParse';

/** 构造基础任务行 */
function baseRow(overrides: Partial<SchedulerTaskRow> = {}): SchedulerTaskRow {
  return {
    id: 1,
    taskId: 'task-1',
    name: '日报',
    enabled: 1,
    times: '["09:00"]',
    sites: '["zhihu-hot"]',
    pushTarget: null,
    threadId: null,
    lastRunAt: null,
    lastDayKey: null,
    lastDayCount: 0,
    lastStatus: null,
    lastError: null,
    lastResultText: null,
    recentRuns: null,
    createTime: 1700000000000,
    updateTime: 1700000001000,
    ...overrides,
  };
}

describe('schedulerStoreParse', () => {
  it('合法行映射为任务', () => {
    const task = rowToTask(
      baseRow({
        pushTarget: '{"channelType":"qq","accountId":"bot","externalChatId":"g1"}',
        lastStatus: 'completed',
        lastDayCount: 3,
      }),
    );
    expect(task.id).toBe('task-1');
    expect(task.enabled).toBe(true);
    expect(task.times).toEqual(['09:00']);
    expect(task.sites).toEqual(['zhihu-hot']);
    expect(task.pushTarget).toEqual({
      channelType: 'qq',
      accountId: 'bot',
      externalChatId: 'g1',
    });
    expect(task.lastStatus).toBe('completed');
    expect(task.lastDayCount).toBe(3);
  });

  it('损坏 JSON 回退空值而非抛错', () => {
    const task = rowToTask(
      baseRow({
        times: 'not-json',
        sites: '{broken',
        pushTarget: '###',
        recentRuns: '@@@',
      }),
    );
    expect(task.times).toEqual([]);
    expect(task.sites).toEqual([]);
    expect(task.pushTarget).toBeNull();
    expect(task.recentRuns).toEqual([]);
  });

  it('站点与运行记录过滤非法项', () => {
    expect(parseSites(['zhihu-hot', 'unknown', 42, 'bilibili-hot'])).toEqual([
      'zhihu-hot',
      'bilibili-hot',
    ]);
    const runs = parseRecentRuns([
      { startedAt: 1, status: 'completed', pushStatus: 'sent' },
      { status: 'failed' },
      'junk',
    ]);
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('completed');
    expect(runs[0].pushStatus).toBe('sent');
  });

  it('非法推送目标与未知 lastStatus 回退', () => {
    expect(parsePushTarget({ channelType: 'qq', accountId: '', externalChatId: 'g' })).toBeNull();
    const task = rowToTask(baseRow({ lastStatus: 'weird', enabled: 0 }));
    expect(task.lastStatus).toBeNull();
    expect(task.enabled).toBe(false);
  });
});
