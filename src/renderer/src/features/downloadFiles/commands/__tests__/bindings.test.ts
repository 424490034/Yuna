import {
  clearCommandBinding,
  getCommandAccelerator,
  getCommandBindingState,
  resetAllCommandBindings,
  resetCommandBinding,
  setCommandBinding,
  subscribeCommandBindings,
} from '../bindings';

describe('命令快捷键绑定', () => {
  beforeEach(() => {
    resetAllCommandBindings();
    window.localStorage.clear();
  });

  it('默认快捷键来自统一命令目录', () => {
    expect(getCommandAccelerator('app.new-task')).toBe('CmdOrCtrl+N');
    expect(getCommandAccelerator('task.remove')).toBe('Delete');
  });

  it('修改后持久化并通知订阅者', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeCommandBindings(listener);
    const result = setCommandBinding('app.new-task', 'Ctrl+Alt+N');
    expect(result.ok).toBe(true);
    expect(getCommandAccelerator('app.new-task')).toBe('CmdOrCtrl+Alt+N');
    expect(listener).toHaveBeenCalled();
    expect(
      JSON.parse(
        window.localStorage.getItem('download-center-command-bindings') ?? '{}',
      ),
    ).toEqual({ 'app.new-task': 'CmdOrCtrl+Alt+N' });
    unsubscribe();
  });

  it('冲突快捷键被拒绝且不写入', () => {
    const result = setCommandBinding('app.new-task', 'CmdOrCtrl+I');
    expect(result).toEqual({
      ok: false,
      reason: 'conflict',
      conflictId: 'app.toggle-inspector',
    });
    expect(getCommandAccelerator('app.new-task')).toBe('CmdOrCtrl+N');
  });

  it('支持清除绑定与恢复默认', () => {
    setCommandBinding('task.pause', 'Ctrl+Alt+P');
    clearCommandBinding('task.pause');
    expect(getCommandAccelerator('task.pause')).toBeNull();
    resetCommandBinding('task.pause');
    expect(getCommandAccelerator('task.pause')).toBe('CmdOrCtrl+P');
    expect(getCommandBindingState().overrides).toEqual({});
  });
});
