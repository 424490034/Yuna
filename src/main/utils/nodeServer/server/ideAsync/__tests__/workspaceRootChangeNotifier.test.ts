/**
 * @jest-environment node
 */
// workspaceRootChangeNotifier 用例：窗口根变更广播的定向与全量语义
import { notifyWorkspaceRootChanged } from '../workspaceRootChangeNotifier';
import { broadcastToYunaWindows } from '../../../../routerWin/ide/yunaAppWindow';

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: jest.fn(),
}));

beforeEach(() => {
  (broadcastToYunaWindows as jest.Mock).mockReset();
});

describe('notifyWorkspaceRootChanged', () => {
  it('传入窗口 id 时定向通知该窗口（同根/异根语义一致，不抑制）', () => {
    notifyWorkspaceRootChanged('D:/ws-a', 'win-a');
    expect(broadcastToYunaWindows).toHaveBeenCalledWith('yuna-shell:pluginsChanged', undefined, {
      winIds: new Set(['win-a']),
    });

    notifyWorkspaceRootChanged('D:/ws-b', 'win-b');
    expect(broadcastToYunaWindows).toHaveBeenLastCalledWith('yuna-shell:pluginsChanged', undefined, {
      winIds: new Set(['win-b']),
    });
    expect(broadcastToYunaWindows).toHaveBeenCalledTimes(2);
  });

  it('关闭工作区（null）也广播；缺省窗口 id 保持全量广播兼容', () => {
    notifyWorkspaceRootChanged(null, 'win-a');
    expect(broadcastToYunaWindows).toHaveBeenCalledWith('yuna-shell:pluginsChanged', undefined, {
      winIds: new Set(['win-a']),
    });

    notifyWorkspaceRootChanged('D:/ws-a');
    expect(broadcastToYunaWindows).toHaveBeenLastCalledWith('yuna-shell:pluginsChanged');
  });

  it('undefined 表示不更新，不广播', () => {
    notifyWorkspaceRootChanged(undefined, 'win-a');
    expect(broadcastToYunaWindows).not.toHaveBeenCalled();
  });
});
