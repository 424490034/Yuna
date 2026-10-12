/**
 * asyncWindow open handler 测试 — 独立终端窗口打开时的调用方窗口身份透传
 *
 * 覆盖：openTerminal 分支把调用方窗口 id 作为第三参数交给窗口工厂（终端缺省 cwd 的来源），
 * 宿主归属只影响第一参数；缺参拒绝路径不触发窗口创建。
 */

// info mock 窗口工厂：单测仅验证调用契约，真实 BrowserWindow 创建由窗口层自身覆盖
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  resolveYunaWindowHostId: jest.fn(),
  openAsyncTerminalWindow: jest.fn(),
  openOrFocusAsyncSurfaceWindow: jest.fn(),
}));

import handleYunaWindowOpen from '../open';
import {
  openAsyncTerminalWindow,
  openOrFocusAsyncSurfaceWindow,
  resolveYunaWindowHostId,
} from '../../../../routerWin/ide/yunaAppWindow';

/** 终端窗口创建 mock */
const mockOpenTerminal = openAsyncTerminalWindow as jest.Mock;

/** 宿主归属解析 mock */
const mockResolveHost = resolveYunaWindowHostId as jest.Mock;

/** 布局 surface 打开 mock */
const mockOpenSurface = openOrFocusAsyncSurfaceWindow as jest.Mock;

/** 构造 handler 入参（LogicFuncProps 最小形状） */
function makeProps(
  body: Record<string, unknown>,
): Parameters<typeof handleYunaWindowOpen>[0] {
  return {
    requestBody: { body },
  } as unknown as Parameters<typeof handleYunaWindowOpen>[0];
}

describe('asyncWindow open handler', () => {
  beforeEach(() => {
    mockOpenTerminal.mockReset();
    mockResolveHost.mockReset();
    mockOpenSurface.mockReset();
    // info 缺省无注册归属：宿主以调用方自身兜底
    mockResolveHost.mockReturnValue(undefined);
    mockOpenTerminal.mockReturnValue('created');
  });

  it('openTerminal：调用方窗口 id 透传给终端窗口工厂（缺省 cwd 来源）', async () => {
    const resp = await handleYunaWindowOpen(
      makeProps({
        action: 'openTerminal',
        yunaWinId: 'win-caller',
        startPage: true,
      }),
    );

    expect(mockOpenTerminal).toHaveBeenCalledWith('win-caller', true, 'win-caller');
    expect(resp).toEqual({ ok: true, action: 'created' });
  });

  it('openTerminal：宿主取注册归属，调用方窗口 id 仍原样透传', async () => {
    mockResolveHost.mockReturnValue('win-host');

    await handleYunaWindowOpen(
      makeProps({ action: 'openTerminal', yunaWinId: 'win-caller' }),
    );

    expect(mockOpenTerminal).toHaveBeenCalledWith('win-host', false, 'win-caller');
  });

  it('openTerminal：缺少调用方窗口 id 时拒绝且不创建窗口', async () => {
    const resp = await handleYunaWindowOpen(makeProps({ action: 'openTerminal' }));

    expect(resp).toEqual({ ok: false, error: 'invalid-params' });
    expect(mockOpenTerminal).not.toHaveBeenCalled();
  });
});
