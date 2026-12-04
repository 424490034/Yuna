import type { Aria2NotificationCategory } from '../../types/monitor';
import {
  buildNotificationHiddenFilter,
  buildPeriodicNotificationSourceKey,
  buildTaskNotificationSourceKey,
  DEFAULT_NOTIFICATION_PREFERENCES,
  getHiddenNotificationKinds,
  isSystemNotificationEnabled,
  normalizeNotificationPreferences,
} from '../aria2NotificationPolicy';

describe('aria2NotificationPolicy', () => {
  it('默认全部开启且不隐藏任何分类', () => {
    expect(getHiddenNotificationKinds(DEFAULT_NOTIFICATION_PREFERENCES)).toEqual(
      [],
    );
  });

  it('站内完成关闭时只隐藏完成分类', () => {
    const preferences = normalizeNotificationPreferences({
      notifyInAppOnComplete: false,
    });
    expect(getHiddenNotificationKinds(preferences)).toEqual(['task-complete']);
  });

  it('任务通知总开关关闭时隐藏全部任务阶段', () => {
    const preferences = normalizeNotificationPreferences({
      taskNotification: false,
    });
    expect(getHiddenNotificationKinds(preferences)).toEqual([
      'task-add',
      'task-start',
      'task-complete',
      'task-error',
    ]);
  });

  it('系统通道与站内通道互不影响', () => {
    const preferences = normalizeNotificationPreferences({
      notifyInAppOnComplete: false,
      notifyInAppOnError: false,
      notifyOnComplete: true,
      notifyOnError: true,
    });
    expect(isSystemNotificationEnabled('task-complete', preferences)).toBe(true);
    expect(isSystemNotificationEnabled('task-error', preferences)).toBe(true);
  });

  it('系统接收/开始/完成/失败独立开关生效，引擎故障跟随失败开关', () => {
    const preferences = normalizeNotificationPreferences({
      notifyOnAdd: true,
      notifyOnStart: false,
      notifyOnComplete: false,
      notifyOnError: true,
    });
    expect(isSystemNotificationEnabled('task-add', preferences)).toBe(true);
    expect(isSystemNotificationEnabled('task-start', preferences)).toBe(false);
    expect(isSystemNotificationEnabled('task-complete', preferences)).toBe(false);
    expect(isSystemNotificationEnabled('task-error', preferences)).toBe(true);
    expect(isSystemNotificationEnabled('engine', preferences)).toBe(true);
    expect(isSystemNotificationEnabled('tracker', preferences)).toBe(true);
  });

  it('系统接收与开始通知默认开启', () => {
    expect(
      isSystemNotificationEnabled(
        'task-add',
        DEFAULT_NOTIFICATION_PREFERENCES,
      ),
    ).toBe(true);
    expect(
      isSystemNotificationEnabled(
        'task-start',
        DEFAULT_NOTIFICATION_PREFERENCES,
      ),
    ).toBe(true);
  });

  it('任务幂等键按分类与任务生成', () => {
    expect(buildTaskNotificationSourceKey('task-complete', 'g1')).toBe(
      'task:g1:task-complete',
    );
    expect(buildTaskNotificationSourceKey('task-start', 'g1')).toBe(
      'task:g1:task-start',
    );
    expect(buildTaskNotificationSourceKey('task-complete', '')).toBe('');
  });

  it('隐藏分类过滤条件用于列表、未读与清空', () => {
    expect(buildNotificationHiddenFilter([])).toEqual({
      clause: '',
      params: [],
    });
    expect(
      buildNotificationHiddenFilter(['task-complete', 'task-error']),
    ).toEqual({
      clause: ' AND category NOT IN (?, ?)',
      params: ['task-complete', 'task-error'],
    });
  });

  it('周期通知按分钟分桶去重', () => {
    const category: Aria2NotificationCategory = 'engine';
    expect(buildPeriodicNotificationSourceKey(category, 'down', 60000)).toBe(
      buildPeriodicNotificationSourceKey(category, 'down', 119999),
    );
    expect(buildPeriodicNotificationSourceKey(category, 'down', 120000)).not.toBe(
      buildPeriodicNotificationSourceKey(category, 'down', 60000),
    );
  });
});
