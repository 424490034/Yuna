/**
 * chatContinuationCore 测试：续跑启动历史守卫
 */
import { canStartIdeTurnWithHistory } from '../chatContinuationCore';

describe('canStartIdeTurnWithHistory', () => {
  it('线程存在且历史非空时允许启动', () => {
    expect(canStartIdeTurnWithHistory({ threadExists: true, historyLength: 1 })).toBe(true);
  });

  it('线程已删除时拒绝启动', () => {
    expect(canStartIdeTurnWithHistory({ threadExists: false, historyLength: 1 })).toBe(false);
  });

  it('历史为空时拒绝启动', () => {
    expect(canStartIdeTurnWithHistory({ threadExists: true, historyLength: 0 })).toBe(false);
  });
});
