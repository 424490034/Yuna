// info yuna 托盘命令广播逻辑测试（electron 以 mock 注入，不依赖运行时）

import { BrowserWindow } from 'electron';
import {
  YUNA_SHELL_TRAY_COMMAND_CHANNEL,
  sendTrayCommand,
} from '../yunaAppTray';

// info 注入 electron mock：仅覆盖被测模块用到的 BrowserWindow 静态方法
jest.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: jest.fn(),
  },
}));

/** 构造伪造的 yuna 窗口对象 */
const createFakeWindow = (
  url: string,
  overrides?: {
    isLoading?: boolean;
    isMinimized?: boolean;
  },
) => {
  // info 一次性事件监听表（挂在 webContents 上，与真实 API 行为一致）
  const listeners = new Map<string, () => void>();
  return {
    isDestroyed: jest.fn(() => false),
    isMinimized: jest.fn(() => overrides?.isMinimized ?? false),
    restore: jest.fn(),
    show: jest.fn(),
    focus: jest.fn(),
    webContents: {
      getURL: jest.fn(() => url),
      isLoading: jest.fn(() => overrides?.isLoading ?? false),
      send: jest.fn(),
      isDestroyed: jest.fn(() => false),
      once: jest.fn((event: string, callback: () => void) => {
        listeners.set(event, callback);
      }),
    },
    /** 触发 webContents 一次性事件回调（用于模拟 did-finish-load） */
    emitOnce: (event: string) => {
      const callback = listeners.get(event);
      if (callback) {
        callback();
      }
    },
  };
};

type FakeWindow = ReturnType<typeof createFakeWindow>;

/** 将伪造窗口注入 BrowserWindow.getAllWindows */
const mockAllWindows = (windows: FakeWindow[]) => {
  (BrowserWindow.getAllWindows as jest.Mock).mockReturnValue(windows);
};

describe('sendTrayCommand', () => {
  beforeEach(() => {
    (BrowserWindow.getAllWindows as jest.Mock).mockReset();
  });

  // info 通道名保持与渲染层订阅一致
  it('广播通道为 yuna-shell:trayCommand', () => {
    expect(YUNA_SHELL_TRAY_COMMAND_CHANNEL).toBe('yuna-shell:trayCommand');
  });

  // info 无 yuna 窗口时不广播也不报错
  it('无 yuna 窗口时不广播命令', () => {
    mockAllWindows([]);
    expect(() => sendTrayCommand('newThread')).not.toThrow();
  });

  // info 非 yuna 窗口（主应用窗口）应被忽略
  it('仅有非 yuna 窗口时不广播命令', () => {
    const mainWindow = createFakeWindow('file:///app/index.html');
    mockAllWindows([mainWindow]);
    sendTrayCommand('openSettings');
    expect(mainWindow.webContents.send).not.toHaveBeenCalled();
  });

  // info 窗口加载完成时立即广播，并先恢复展示聚焦
  it('窗口已加载完成时立即广播命令', () => {
    const ideWin = createFakeWindow(
      'file:///app/dist-electron/renderer/packages/ide/ide.html?surface=editor&yunaWinId=1',
    );
    mockAllWindows([ideWin]);
    sendTrayCommand('newThread');
    expect(ideWin.show).toHaveBeenCalled();
    expect(ideWin.focus).toHaveBeenCalled();
    expect(ideWin.webContents.send).toHaveBeenCalledWith(
      YUNA_SHELL_TRAY_COMMAND_CHANNEL,
      { command: 'newThread' },
    );
  });

  // info 窗口加载中时等待 did-finish-load 后再广播
  it('窗口加载中时等 did-finish-load 后广播', () => {
    const ideWin = createFakeWindow(
      'file:///app/dist-electron/renderer/packages/ide/ide.html?surface=agent&yunaWinId=1',
      { isLoading: true },
    );
    mockAllWindows([ideWin]);
    sendTrayCommand('openSettings');
    expect(ideWin.webContents.send).not.toHaveBeenCalled();
    ideWin.emitOnce('did-finish-load');
    expect(ideWin.webContents.send).toHaveBeenCalledWith(
      YUNA_SHELL_TRAY_COMMAND_CHANNEL,
      { command: 'openSettings' },
    );
  });

  // info 最小化窗口先还原再展示聚焦
  it('最小化窗口先还原再展示', () => {
    const ideWin = createFakeWindow(
      'file:///app/dist-electron/renderer/packages/ide/ide.html?yunaWinId=1',
      { isMinimized: true },
    );
    mockAllWindows([ideWin]);
    sendTrayCommand('newThread');
    expect(ideWin.restore).toHaveBeenCalled();
    expect(ideWin.show).toHaveBeenCalled();
    expect(ideWin.focus).toHaveBeenCalled();
  });

  // info 主窗口定位优先 agent surface，其次 editor
  it('agent surface 优先于 editor surface', () => {
    const editorWin = createFakeWindow(
      'file:///app/dist-electron/renderer/packages/ide/ide.html?surface=editor&yunaWinId=1',
    );
    const agentWin = createFakeWindow(
      'file:///app/dist-electron/renderer/packages/ide/ide.html?surface=agent&yunaWinId=2',
    );
    mockAllWindows([editorWin, agentWin]);
    sendTrayCommand('newThread');
    expect(agentWin.focus).toHaveBeenCalled();
    expect(editorWin.focus).not.toHaveBeenCalled();
  });
});
