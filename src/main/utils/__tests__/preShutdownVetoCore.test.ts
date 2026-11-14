/**
 * @jest-environment node
 */
import {
  buildPreShutdownVetoDialog,
  resolvePreShutdownVetoDecision,
} from '../preShutdownVetoCore';

describe('buildPreShutdownVetoDialog', () => {
  it('携带钩子名与否决说明，默认与取消均为退出取消', () => {
    const spec = buildPreShutdownVetoDialog({
      blockedBy: 'guard-exit',
      reason: '仍有未提交的改动',
    });
    expect(spec.title).toBe('退出前检查未通过');
    expect(spec.message).toContain('guard-exit');
    expect(spec.detail).toContain('仍有未提交的改动');
    expect(spec.detail).toContain('可能丢失未保存的工作');
    expect(spec.buttons).toEqual(['取消退出', '仍然退出']);
    expect(spec.defaultId).toBe(0);
    expect(spec.cancelId).toBe(0);
  });

  it('钩子名缺失时使用可读占位', () => {
    const spec = buildPreShutdownVetoDialog({});
    expect(spec.message).toContain('未知钩子');
    expect(spec.detail).not.toContain('\n\n\n');
  });
});

describe('resolvePreShutdownVetoDecision', () => {
  it('仅「仍然退出」放行，其余一律取消', () => {
    expect(resolvePreShutdownVetoDecision(1)).toBe('force');
    expect(resolvePreShutdownVetoDecision(0)).toBe('cancel');
    expect(resolvePreShutdownVetoDecision(-1)).toBe('cancel');
    expect(resolvePreShutdownVetoDecision(99)).toBe('cancel');
  });
});
