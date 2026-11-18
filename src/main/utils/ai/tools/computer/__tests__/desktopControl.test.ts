/**
 * @jest-environment node
 */
// info 桌面控制工具用例：输入动作需审批、管理动作免审批、安全动作分类稳定

import { isDesktopControlInputAction } from '../desktopControl';

describe('desktopControl 审批分类', () => {
  it('输入类动作全部需要审批', () => {
    for (const action of [
      'move',
      'click',
      'double_click',
      'type',
      'press',
      'shortcut',
      'drag',
      'scroll',
    ]) {
      expect(isDesktopControlInputAction(action)).toBe(true);
    }
  });

  it('停止/取消/强制终止/状态/关闭会话不需要审批（便于用户止损）', () => {
    for (const action of ['status', 'stop', 'cancel', 'force_stop', 'close_session']) {
      expect(isDesktopControlInputAction(action)).toBe(false);
    }
  });

  it('打开应用需要审批（不得绕过 computer.control）', () => {
    expect(isDesktopControlInputAction('open_application')).toBe(true);
  });

  it('resume 需要用户确认（Escape 后不得由模型自行恢复）', () => {
    expect(isDesktopControlInputAction('resume')).toBe(true);
  });

  it('未知动作按需要审批处理（失败关闭）', () => {
    expect(isDesktopControlInputAction('mystery')).toBe(true);
  });
});
