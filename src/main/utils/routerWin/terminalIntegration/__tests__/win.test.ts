// info 终端集成窗口创建测试：创建即登记 yuna 平台窗口，复用窗口不重复登记
import { BrowserWindow } from 'electron';
import { registerYunaPlatformWindow } from '../../ide/yunaAppWindow';
import { openTerminalIntegrationWin } from '../win';

// info electron 窗口构造与实例方法全部 mock
jest.mock('electron', () => ({ BrowserWindow: jest.fn() }));

// info 避开主进程入口真实初始化，并给出终端窗口加载地址
jest.mock('../../../../main', () => ({
  PreloadPath: '/tmp/preload.js',
  TerminalIntegrationPath: 'http://127.0.0.1:3000/index.html?hashRouter=terminalIntegrationRoute',
}));

// info 固定运行环境常量
jest.mock('../../../../config/config', () => ({ appPath: '/tmp/app', isDevelopment: false }));

// info 固定 IPC 通道常量
jest.mock('../../../../consts', () => ({
  IpcMainKey: { TerminalIntegrationPaneOpen: 'terminal-integration-pane-open' },
}));

// info 窗口登记单测：仅断言调用参数，不触碰真实注册表
jest.mock('../../ide/yunaAppWindow', () => ({
  registerYunaPlatformWindow: jest.fn(),
}));

// info 假窗口实例
type FakeWindow = {
  // info 加载地址
  loadURL: jest.Mock<void, [string]>;
  // info 一次性事件
  once: jest.Mock<void, [string, () => void]>;
  // info 常驻事件
  on: jest.Mock<void, [string, () => void]>;
  // info 展示/聚焦
  show: jest.Mock<void, []>;
  focus: jest.Mock<void, []>;
  // info 最小化状态
  isMinimized: jest.Mock<boolean, []>;
  restore: jest.Mock<void, []>;
  // info 存活状态
  isDestroyed: jest.Mock<boolean, []>;
  // info 渲染层通道
  webContents: { isDestroyed: jest.Mock<boolean, []> };
};

// info 创建假窗口
const createFakeWindow = (): FakeWindow => ({
  loadURL: jest.fn(),
  once: jest.fn(),
  on: jest.fn(),
  show: jest.fn(),
  focus: jest.fn(),
  isMinimized: jest.fn(() => false),
  restore: jest.fn(),
  isDestroyed: jest.fn(() => false),
  webContents: { isDestroyed: jest.fn(() => false) },
});

describe('openTerminalIntegrationWin', () => {
  beforeEach(() => {
    (registerYunaPlatformWindow as jest.Mock).mockReset();
    (registerYunaPlatformWindow as jest.Mock).mockReturnValue({
      yunaWinId: 'win-terminal-1',
      url: 'http://127.0.0.1:3000/index.html?hashRouter=terminalIntegrationRoute&yunaWinId=win-terminal-1',
    });
  });

  it('创建窗口时登记一次并使用带 yunaWinId 的地址；复用窗口不再登记', () => {
    // info 假窗口与构造器
    const fakeWin = createFakeWindow();
    const browserWindowMock = BrowserWindow as unknown as jest.Mock;
    browserWindowMock.mockReturnValue(fakeWin);

    // info 首次打开：创建窗口
    const created = openTerminalIntegrationWin();
    expect(registerYunaPlatformWindow).toHaveBeenCalledTimes(1);
    // info 登记 kind 为 terminal，且加载地址保留 hashRouter
    expect((registerYunaPlatformWindow as jest.Mock).mock.calls[0]?.[0]).toBe(fakeWin);
    expect((registerYunaPlatformWindow as jest.Mock).mock.calls[0]?.[1]).toBe('terminal');
    expect(String((registerYunaPlatformWindow as jest.Mock).mock.calls[0]?.[2])).toContain(
      'hashRouter=terminalIntegrationRoute',
    );
    // info 使用登记返回的带 yunaWinId 地址加载
    expect(fakeWin.loadURL).toHaveBeenCalledWith(
      'http://127.0.0.1:3000/index.html?hashRouter=terminalIntegrationRoute&yunaWinId=win-terminal-1',
    );
    expect(created).toBe(fakeWin as unknown as BrowserWindow);

    // info 再次打开：复用存活窗口，不重复登记
    const reused = openTerminalIntegrationWin();
    expect(reused).toBe(created);
    expect(registerYunaPlatformWindow).toHaveBeenCalledTimes(1);
  });
});
