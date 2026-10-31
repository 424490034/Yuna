// info 桌宠跳转会话核心测试：窗口识别、聚焦广播、新开窗口时序与异常兜底
import type { BrowserWindow } from 'electron';

// info electron 仅需 BrowserWindow.getAllWindows 静态方法
jest.mock('electron', () => ({
  BrowserWindow: { getAllWindows: jest.fn() },
}));

// info 广播函数替换为桩，断言频道与负载
jest.mock('../../routerWin/ide/yunaAppWindow', () => ({
  broadcastToYunaWindows: jest.fn(),
}));

// info 窗口集合与开窗入口替换为桩
jest.mock('../../routerWin/ide/win', () => ({
  getIdeWin: jest.fn(),
  openIdeWin: jest.fn(),
}));

import { broadcastToYunaWindows } from '../../routerWin/ide/yunaAppWindow';
import { getIdeWin, openIdeWin } from '../../routerWin/ide/win';
import { focusIdeThread, PET_FOCUS_THREAD_CHANNEL } from '../petFocusThread';

// info electron mock 值引用（import type 会编译擦除，值位置须经 requireMock 获取）
const electronMock = jest.requireMock('electron') as {
  BrowserWindow: { getAllWindows: jest.Mock };
};

/** 测试用假窗口形状 */
interface FakeIdeWindow {
  isDestroyed: jest.Mock<boolean, []>;
  isMinimized: jest.Mock<boolean, []>;
  restore: jest.Mock<void, []>;
  show: jest.Mock<void, []>;
  focus: jest.Mock<void, []>;
  webContents: {
    getURL: jest.Mock<string, []>;
    isLoading: jest.Mock<boolean, []>;
    once: jest.Mock<void, [string, () => void]>;
  };
  /** 触发页面加载完成事件 */
  emitLoaded: () => void;
}

/** 创建指定页面地址的假窗口 */
const createFakeWindow = (
  url: string,
  opts?: { minimized?: boolean; loading?: boolean },
): FakeIdeWindow => {
  // info 一次性事件回调表（did-finish-load 等）
  const listeners = new Map<string, () => void>();
  return {
    isDestroyed: jest.fn(() => false),
    isMinimized: jest.fn(() => opts?.minimized ?? false),
    restore: jest.fn(),
    show: jest.fn(),
    focus: jest.fn(),
    webContents: {
      getURL: jest.fn(() => url),
      isLoading: jest.fn(() => opts?.loading ?? false),
      once: jest.fn((event: string, callback: () => void) => {
        listeners.set(event, callback);
      }),
    },
    emitLoaded: () => {
      listeners.get('did-finish-load')?.();
    },
  };
};

// info 假窗口收敛为 BrowserWindow 类型
const asWindow = (win: FakeIdeWindow): BrowserWindow => win as unknown as BrowserWindow;

describe('focusIdeThread', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('已有存活 ide 窗口时聚焦并单次广播，不做延迟重试', async () => {
    // info 经典集合中的存活 ide 窗口
    const ideWin = createFakeWindow('http://127.0.0.1:3000/packages/ide/ide.html?yunaWinId=a');
    (getIdeWin as jest.Mock).mockReturnValue(asWindow(ideWin));
    electronMock.BrowserWindow.getAllWindows.mockReturnValue([asWindow(ideWin)]);

    const result = await focusIdeThread('thread-1');

    // info 受理成功且聚焦窗口
    expect(result).toEqual({ ok: true });
    expect(ideWin.show).toHaveBeenCalledTimes(1);
    expect(ideWin.focus).toHaveBeenCalledTimes(1);
    // info 广播频道与负载正确
    expect(broadcastToYunaWindows).toHaveBeenCalledTimes(1);
    expect(broadcastToYunaWindows).toHaveBeenCalledWith(PET_FOCUS_THREAD_CHANNEL, {
      threadId: 'thread-1',
    });
    // info 复用窗口不安排延迟重试
    jest.advanceTimersByTime(5000);
    expect(broadcastToYunaWindows).toHaveBeenCalledTimes(1);
  });

  it('目标窗口最小化时先还原再聚焦', async () => {
    // info 最小化状态的 ide 窗口
    const minimizedWin = createFakeWindow('file:///app/ide.html', { minimized: true });
    (getIdeWin as jest.Mock).mockReturnValue(asWindow(minimizedWin));
    electronMock.BrowserWindow.getAllWindows.mockReturnValue([asWindow(minimizedWin)]);

    const result = await focusIdeThread('thread-2');

    expect(result).toEqual({ ok: true });
    expect(minimizedWin.restore).toHaveBeenCalledTimes(1);
    expect(minimizedWin.show).toHaveBeenCalledTimes(1);
    expect(minimizedWin.focus).toHaveBeenCalledTimes(1);
  });

  it('仅聚焦 ide 宿主页面窗口，主窗口等非 ide 页面不入选也不新开窗', async () => {
    // info 主窗口（index.html）与 ide 布局窗口（ide.html）；经典集合为空
    const mainWin = createFakeWindow('http://127.0.0.1:3000/index.html?hashRouter=main');
    const agentWin = createFakeWindow('http://127.0.0.1:3000/packages/ide/ide.html?surface=agent');
    (getIdeWin as jest.Mock).mockReturnValue(null);
    electronMock.BrowserWindow.getAllWindows.mockReturnValue([
      asWindow(mainWin),
      asWindow(agentWin),
    ]);

    const result = await focusIdeThread('thread-3');

    expect(result).toEqual({ ok: true });
    // info 只聚焦 ide 页面窗口
    expect(agentWin.focus).toHaveBeenCalledTimes(1);
    expect(mainWin.show).not.toHaveBeenCalled();
    expect(mainWin.focus).not.toHaveBeenCalled();
    // info 存在候选窗口时不新开窗
    expect(openIdeWin).not.toHaveBeenCalled();
  });

  it('无窗口时新开 ide 窗口（已加载完）并按重试表多次广播', async () => {
    // info 无任何存活窗口
    (getIdeWin as jest.Mock).mockReturnValue(null);
    electronMock.BrowserWindow.getAllWindows.mockReturnValue([]);
    // info 新开窗口已完成加载
    const createdWin = createFakeWindow('http://127.0.0.1:3000/packages/ide/ide.html', {
      loading: false,
    });
    (openIdeWin as jest.Mock).mockReturnValue(asWindow(createdWin));

    const result = await focusIdeThread('thread-4');

    expect(result).toEqual({ ok: true });
    expect(openIdeWin).toHaveBeenCalledTimes(1);
    // info 立即广播一次 + 三个延迟重试
    expect(broadcastToYunaWindows).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(300);
    expect(broadcastToYunaWindows).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(700);
    expect(broadcastToYunaWindows).toHaveBeenCalledTimes(3);
    jest.advanceTimersByTime(1500);
    expect(broadcastToYunaWindows).toHaveBeenCalledTimes(4);
    expect(broadcastToYunaWindows).toHaveBeenLastCalledWith(PET_FOCUS_THREAD_CHANNEL, {
      threadId: 'thread-4',
    });
  });

  it('无窗口且新开窗口加载中时，待 did-finish-load 后再广播', async () => {
    // info 新开窗口仍在加载
    (getIdeWin as jest.Mock).mockReturnValue(null);
    electronMock.BrowserWindow.getAllWindows.mockReturnValue([]);
    const createdWin = createFakeWindow('http://127.0.0.1:3000/packages/ide/ide.html', {
      loading: true,
    });
    (openIdeWin as jest.Mock).mockReturnValue(asWindow(createdWin));

    const result = await focusIdeThread('thread-5');

    expect(result).toEqual({ ok: true });
    // info 加载完成前不广播
    expect(broadcastToYunaWindows).not.toHaveBeenCalled();
    // info 页面加载完成后广播一次并安排重试
    createdWin.emitLoaded();
    expect(broadcastToYunaWindows).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(5000);
    expect(broadcastToYunaWindows).toHaveBeenCalledTimes(4);
  });

  it('空 threadId 直接失败，不开窗不广播', async () => {
    const result = await focusIdeThread('   ');

    expect(result).toEqual({ ok: false, error: 'missing-threadId' });
    expect(openIdeWin).not.toHaveBeenCalled();
    expect(broadcastToYunaWindows).not.toHaveBeenCalled();
  });

  it('新开窗口失败时返回失败原因', async () => {
    // info 开窗入口返回空
    (getIdeWin as jest.Mock).mockReturnValue(null);
    electronMock.BrowserWindow.getAllWindows.mockReturnValue([]);
    (openIdeWin as jest.Mock).mockReturnValue(null);

    const result = await focusIdeThread('thread-6');

    expect(result).toEqual({ ok: false, error: 'open-ide-window-failed' });
  });
});
