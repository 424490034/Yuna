import {
  normalizeTaskTrackerError,
  resolveTaskTrackerApplyDecision,
  resolveTaskTrackerFailureDecision,
} from '../taskTrackerApply';

describe('taskTrackerApply', () => {
  it('活动任务存在变更时先暂停后恢复', () => {
    expect(resolveTaskTrackerApplyDecision('active', true)).toEqual({
      pause: true,
      resume: true,
    });
  });

  it('非活动任务或没有变更时不暂停', () => {
    expect(resolveTaskTrackerApplyDecision('paused', true)).toEqual({
      pause: false,
      resume: false,
    });
    expect(resolveTaskTrackerApplyDecision('active', false)).toEqual({
      pause: false,
      resume: false,
    });
  });

  it('仅在本次应用暂停过任务时失败恢复', () => {
    expect(resolveTaskTrackerFailureDecision(true)).toEqual({ resume: true });
    expect(resolveTaskTrackerFailureDecision(false)).toEqual({
      resume: false,
    });
  });

  it('将 GID not found 转换为可读文案', () => {
    expect(
      normalizeTaskTrackerError(new Error('GID 0123456789 not found')),
    ).toBe('任务已不在下载引擎中，无法读取 Tracker 信息');
  });

  it('保留普通错误文案', () => {
    expect(normalizeTaskTrackerError(new Error('引擎离线'))).toBe('引擎离线');
    expect(normalizeTaskTrackerError(undefined)).toBe('Tracker 操作失败');
  });
});
