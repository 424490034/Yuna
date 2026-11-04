/**
 * schedulerStore 单测：JSON 列宽松解析与行映射。
 */

import {
  parsePushTarget,
  parseRecentRuns,
  parseSites,
  rowToTask,
} from '../schedulerStore';

/** 构造完整行数据 */
function makeRow(patch: Record<string, unknown> = {}) {
  return {
    id: 1,
    taskId: 'sch.demo',
    name: '日报',
    enabled: 1,
    times: '["10:00","15:00"]',
    sites: '["zhihu-hot","bilibili-hot"]',
    pushTarget: '{"channelType":"onebot","accountId":"acc","externalChatId":"group:1"}',
    threadId: 'thread-1',
    lastRunAt: 1000,
    lastDayKey: '2026-11-03',
    lastDayCount: 1,
    lastStatus: 'completed',
    lastError: null,
    lastResultText: '摘要',
    recentRuns: '[{"startedAt":900,"finishedAt":1000,"status":"completed","pushStatus":"sent","textPreview":"ok"}]',
    createTime: 500,
    updateTime: 1000,
    ...patch,
  };
}

describe('parseSites', () => {
  it('过滤未知站点并去重', () => {
    expect(parseSites(['zhihu-hot', 'unknown', 'zhihu-hot', 'bilibili-hot'])).toEqual([
      'zhihu-hot',
      'bilibili-hot',
    ]);
  });

  it('非数组返回空数组', () => {
    expect(parseSites(null)).toEqual([]);
  });
});

describe('parsePushTarget', () => {
  it('字段完整时返回目标', () => {
    expect(
      parsePushTarget({
        channelType: 'onebot',
        accountId: 'acc',
        externalChatId: 'group:1',
      }),
    ).toEqual({
      channelType: 'onebot',
      accountId: 'acc',
      externalChatId: 'group:1',
    });
  });

  it('字段缺失返回 null', () => {
    expect(parsePushTarget({ channelType: 'onebot' })).toBeNull();
    expect(parsePushTarget(null)).toBeNull();
  });
});

describe('parseRecentRuns', () => {
  it('保留合法记录并丢弃损坏项', () => {
    const runs = parseRecentRuns([
      { startedAt: 1, status: 'completed', pushStatus: 'sent', textPreview: 'a' },
      { startedAt: 'bad', status: 'completed' },
      { startedAt: 2, status: 'unknown' },
    ]);
    expect(runs).toHaveLength(1);
    expect(runs[0].startedAt).toBe(1);
  });

  it('非法推送状态回退 none', () => {
    const runs = parseRecentRuns([
      { startedAt: 1, status: 'failed', pushStatus: 'weird' },
    ]);
    expect(runs[0].pushStatus).toBe('none');
  });
});

describe('rowToTask', () => {
  it('完整行映射为任务定义', () => {
    const task = rowToTask(makeRow());
    expect(task.id).toBe('sch.demo');
    expect(task.enabled).toBe(true);
    expect(task.times).toEqual(['10:00', '15:00']);
    expect(task.sites).toEqual(['zhihu-hot', 'bilibili-hot']);
    expect(task.pushTarget).toEqual({
      channelType: 'onebot',
      accountId: 'acc',
      externalChatId: 'group:1',
    });
    expect(task.recentRuns).toHaveLength(1);
  });

  it('损坏 JSON 回退安全默认值', () => {
    const task = rowToTask(
      makeRow({
        times: '{bad',
        sites: 'null',
        pushTarget: 'oops',
        recentRuns: '{bad',
        lastStatus: 'weird',
        lastDayCount: -2,
      }),
    );
    expect(task.times).toEqual([]);
    expect(task.sites).toEqual([]);
    expect(task.pushTarget).toBeNull();
    expect(task.recentRuns).toEqual([]);
    expect(task.lastStatus).toBeNull();
    expect(task.lastDayCount).toBe(0);
  });
});
