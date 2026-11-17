/**
 * 运行控制器注册表单测（CL2）
 * 覆盖：注册后可暂停/恢复/取消、结束后注销、未知运行返回错误码
 */
import {
  controlCleanseRun,
  registerCleanseControl,
  releaseCleanseControl,
} from '../cleanseRunControl';
import type { CleanseDispatchControl } from '../streamDispatchTypes';

/** 记录动作的控制器 fake */
function makeControl(): { control: CleanseDispatchControl; actions: string[] } {
  const actions: string[] = [];
  return {
    actions,
    control: {
      pause: () => actions.push('pause'),
      resume: () => actions.push('resume'),
      cancel: () => actions.push('cancel'),
    },
  };
}

describe('controlCleanseRun', () => {
  it('运行中可暂停/恢复/取消并透传到分发控制器', () => {
    const { control, actions } = makeControl();
    registerCleanseControl('run-1', control);
    expect(controlCleanseRun('run-1', 'pause')).toEqual({ ok: true });
    expect(controlCleanseRun('run-1', 'resume')).toEqual({ ok: true });
    expect(controlCleanseRun('run-1', 'cancel')).toEqual({ ok: true });
    expect(actions).toEqual(['pause', 'resume', 'cancel']);
    releaseCleanseControl('run-1');
  });

  it('运行结束后控制器注销，不再受理控制', () => {
    const { control } = makeControl();
    registerCleanseControl('run-2', control);
    releaseCleanseControl('run-2');
    expect(controlCleanseRun('run-2', 'pause')).toEqual({ ok: false, error: 'run-not-active' });
  });

  it('未知运行返回 run-not-active', () => {
    expect(controlCleanseRun('run-none', 'cancel')).toEqual({ ok: false, error: 'run-not-active' });
  });
});
