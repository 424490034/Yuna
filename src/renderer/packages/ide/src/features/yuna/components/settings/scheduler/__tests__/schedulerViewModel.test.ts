/**
 * schedulerViewModel 单测：时刻/站点/时间格式化、状态与推送标签、目标 key 映射。
 */

import type { TFunction } from '../../../../../../../../agent-chat/src/i18n';
import type {
  SchedulerPushTargetOption,
  SchedulerTaskView,
} from '../../../../../../../../agent-chat/src/components/settings/scheduler/schedulerClient';
import {
  buildTargetKey,
  findTargetByKey,
  formatDateTime,
  formatSites,
  formatTimes,
  pushStatusLabelKey,
  resolvePushTargetSelection,
  statusLabelKey,
  statusTone,
} from '../../../../../../../../agent-chat/src/components/settings/scheduler/schedulerViewModel';

/** 假翻译函数：直接返回 key */
const t: TFunction = (key) => key;

/** 构造任务视图 */
function makeTask(patch: Partial<SchedulerTaskView> = {}): SchedulerTaskView {
  return {
    id: 'sch.1',
    name: '日报',
    enabled: true,
    times: ['10:00'],
    sites: ['zhihu-hot'],
    pushTarget: null,
    running: false,
    lastStatus: null,
    lastError: null,
    lastResultText: null,
    lastRunAt: null,
    nextRunAt: null,
    recentRuns: [],
    ...patch,
  };
}

describe('formatTimes / formatSites', () => {
  it('拼接时刻与站点', () => {
    expect(formatTimes(['10:00', '15:00'])).toBe('10:00 / 15:00');
    expect(formatSites(['zhihu-hot', 'bilibili-hot'], t)).toBe(
      'settings.scheduler.siteZhihu、settings.scheduler.siteBilibili',
    );
  });

  it('空列表返回占位符', () => {
    expect(formatTimes([])).toBe('—');
    expect(formatSites([], t)).toBe('—');
  });
});

describe('formatDateTime', () => {
  it('格式化本地时间', () => {
    expect(formatDateTime(new Date(2026, 10, 3, 9, 5).getTime(), '未运行')).toBe(
      '2026-11-03 09:05',
    );
  });

  it('空值返回占位符', () => {
    expect(formatDateTime(null, '未运行')).toBe('未运行');
  });
});

describe('statusLabelKey / statusTone', () => {
  it('运行中优先', () => {
    const task = makeTask({ running: true, lastStatus: 'failed' });
    expect(statusLabelKey(task)).toBe('settings.scheduler.running');
    expect(statusTone(task)).toBe('running');
  });

  it('完成/失败/错过/待运行映射', () => {
    expect(statusTone(makeTask({ lastStatus: 'completed' }))).toBe('ok');
    expect(statusTone(makeTask({ lastStatus: 'failed' }))).toBe('error');
    expect(statusTone(makeTask({ lastStatus: 'missed' }))).toBe('warn');
    expect(statusTone(makeTask())).toBe('idle');
  });
});

describe('pushStatusLabelKey', () => {
  it('推送状态映射', () => {
    expect(pushStatusLabelKey('sent')).toBe('settings.scheduler.push.sent');
    expect(pushStatusLabelKey('failed')).toBe('settings.scheduler.push.failed');
    expect(pushStatusLabelKey('skipped')).toBe('settings.scheduler.push.skipped');
    expect(pushStatusLabelKey('other')).toBe('settings.scheduler.push.none');
  });
});

describe('target key', () => {
  const targets: SchedulerPushTargetOption[] = [
    {
      channelType: 'onebot',
      accountId: 'acc',
      externalChatId: 'group:1',
      chatKind: 'group',
      label: 'QQ (OneBot) · 群聊 · group:1',
    },
  ];

  it('key 往返可还原目标', () => {
    const key = buildTargetKey(targets[0]);
    expect(findTargetByKey(key, targets)).toEqual({
      channelType: 'onebot',
      accountId: 'acc',
      externalChatId: 'group:1',
    });
  });

  it('未知 key 返回 null', () => {
    expect(findTargetByKey(undefined, targets)).toBeNull();
    expect(findTargetByKey('missing', targets)).toBeNull();
  });

  it('选项缺失时保留原推送目标', () => {
    const current = {
      channelType: 'onebot',
      accountId: 'acc',
      externalChatId: 'group:1',
    };
    expect(
      resolvePushTargetSelection(buildTargetKey(current), current, []),
    ).toEqual(current);
    expect(resolvePushTargetSelection(undefined, current, [])).toBeNull();
  });
});
