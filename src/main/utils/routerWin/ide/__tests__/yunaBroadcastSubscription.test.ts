// info yuna 窗口广播订阅路由测试：10 窗扇出裁剪、取消订阅、窗口关闭清理、显式定向

import type { BrowserWindow } from 'electron';

// info electron 仅需类型与常量占位，测试不创建真实窗口
jest.mock('electron', () => ({
  BrowserWindow: class {},
  dialog: {},
  screen: { getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1280, height: 800 } }) },
  shell: { openExternal: jest.fn() },
  systemPreferences: { askForMediaAccess: jest.fn() },
}));

// info 避开主进程入口的真实初始化
jest.mock('../../../../main', () => ({ PreloadPath: '/tmp/preload.js' }));

// info 固定运行环境常量
jest.mock('../../../../config/config', () => ({ appPath: '/tmp/app', isDevelopment: false }));

// info 固定 IPC 通道常量
jest.mock('../../../../consts', () => ({
  IpcMainKey: { IdeWindowOpenParams: 'ide-window-open-params' },
}));

// info 进度节流策略不参与路由断言
jest.mock('../../../windowBroadcast/throttlePolicies', () => ({
  resolveBroadcastThrottle: () => null,
}));

// info 窗口根登记与工作区快照在本测试中不参与断言
jest.mock('../../../nodeServer/server/ideAsync/workspaceWindowRoots', () => ({
  markPlatformWindow: jest.fn(),
  unmarkPlatformWindow: jest.fn(),
  registerWindowRoot: jest.fn(),
  readIdeRootForWindow: jest.fn(() => null),
  readInheritedWorkspaceSeed: jest.fn(() => null),
  readWindowRootEntry: jest.fn(() => null),
  unregisterWindowRoot: jest.fn(),
}));

// info 工作区快照仅需满足宿主登记调用
jest.mock('../../../nodeServer/server/ideAsync/workspaceSnapshot', () => ({
  folderIdentityOf: jest.fn(),
  isUntitledConfigPath: jest.fn(() => false),
  readWorkspaceSnapshotV2: jest.fn(() => ({ root: null })),
  resolveStartupConfigPath: jest.fn(() => null),
  settleStartupUntitledSeedSync: jest.fn(),
  workspaceFileIdentityOf: jest.fn(),
  writeWorkspaceSnapshotV2: jest.fn(),
}));

// info 工作区文件扩展名常量
jest.mock('../../../nodeServer/server/ideAsync/workspaceFileCore', () => ({
  WORKSPACE_FILE_EXT: '.yuna-workspace',
}));

/** 测试用假窗口 */
interface FakeWindow {
  /** 窗口是否已销毁 */
  isDestroyed: jest.Mock<boolean, []>;
  /** 关闭窗口 */
  close: jest.Mock<void, []>;
  /** 注册一次性事件 */
  once: jest.Mock<void, [string, () => void]>;
  /** 渲染层通道 */
  webContents: { id: number; send: jest.Mock<void, [string, unknown]> };
  /** 触发已关闭事件 */
  emitClosed: () => void;
}

/** 创建假窗口并记录 closed 回调 */
const createFakeWindow = (id: number): FakeWindow => {
  // info 一次性事件回调表
  const listeners = new Map<string, () => void>();
  return {
    isDestroyed: jest.fn(() => false),
    close: jest.fn(),
    once: jest.fn((event: string, callback: () => void) => {
      listeners.set(event, callback);
    }),
    webContents: { id, send: jest.fn() },
    emitClosed: () => {
      listeners.get('closed')?.();
    },
  };
};

/** 把假窗口收敛为 BrowserWindow 类型 */
const asWindow = (win: FakeWindow): BrowserWindow => win as unknown as BrowserWindow;

describe('yuna 窗口广播订阅路由', () => {
  // info 每例重置模块，隔离窗口注册表与订阅表
  let yuna: typeof import('../yunaAppWindow');
  let center: typeof import('../../../windowBroadcast/windowBroadcastCenter').windowBroadcastCenter;

  beforeEach(async () => {
    jest.resetModules();
    yuna = await import('../yunaAppWindow');
    const centerModule = await import('../../../windowBroadcast/windowBroadcastCenter');
    center = centerModule.windowBroadcastCenter;
  });

  it('未订阅通道保持全量：10 窗全部收到', () => {
    // info 登记 10 个平台窗口
    const windows = Array.from({ length: 10 }, (_, index) => createFakeWindow(index + 1));
    windows.forEach((win) => {
      yuna.registerYunaPlatformWindow(
        asWindow(win),
        'terminal',
        'http://127.0.0.1:3000/index.html',
      );
    });

    yuna.broadcastToYunaWindows('test:broadcast', { type: 'delta' });

    expect(windows.filter((win) => win.webContents.send.mock.calls.length === 1)).toHaveLength(10);
  });

  it('订阅 3 个窗口后只向订阅窗口扇出', () => {
    // info 登记 10 个平台窗口
    const windows = Array.from({ length: 10 }, (_, index) => createFakeWindow(index + 1));
    const bindings = windows.map((win) =>
      yuna.registerYunaPlatformWindow(
        asWindow(win),
        'terminal',
        'http://127.0.0.1:3000/index.html',
      ),
    );

    // info 仅前 3 个窗口订阅该通道
    bindings.slice(0, 3).forEach((binding) => {
      yuna.subscribeYunaWindowTopic(binding.yunaWinId, 'test:broadcast');
    });

    yuna.broadcastToYunaWindows('test:broadcast', { type: 'delta' });

    expect(windows[0].webContents.send).toHaveBeenCalledTimes(1);
    expect(windows[1].webContents.send).toHaveBeenCalledTimes(1);
    expect(windows[2].webContents.send).toHaveBeenCalledTimes(1);
    expect(windows[3].webContents.send).not.toHaveBeenCalled();
    expect(windows[9].webContents.send).not.toHaveBeenCalled();
  });

  it('取消订阅后不再接收该通道广播', () => {
    // info 两个平台窗口
    const winA = createFakeWindow(1);
    const winB = createFakeWindow(2);
    const bindingA = yuna.registerYunaPlatformWindow(
      asWindow(winA),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );
    const bindingB = yuna.registerYunaPlatformWindow(
      asWindow(winB),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );
    yuna.subscribeYunaWindowTopic(bindingA.yunaWinId, 'test:broadcast');
    yuna.subscribeYunaWindowTopic(bindingB.yunaWinId, 'test:broadcast');

    yuna.unsubscribeYunaWindowTopic(bindingA.yunaWinId, 'test:broadcast');
    yuna.broadcastToYunaWindows('test:broadcast', { type: 'delta' });

    expect(winA.webContents.send).not.toHaveBeenCalled();
    expect(winB.webContents.send).toHaveBeenCalledTimes(1);
  });

  it('窗口关闭后订阅被清理，后续广播不再投递', () => {
    // info 两个平台窗口均订阅
    const winA = createFakeWindow(1);
    const winB = createFakeWindow(2);
    const bindingA = yuna.registerYunaPlatformWindow(
      asWindow(winA),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );
    const bindingB = yuna.registerYunaPlatformWindow(
      asWindow(winB),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );
    yuna.subscribeYunaWindowTopic(bindingA.yunaWinId, 'test:broadcast');
    yuna.subscribeYunaWindowTopic(bindingB.yunaWinId, 'test:broadcast');

    // info 关闭窗口 A：注册表与订阅表同步清理
    winA.emitClosed();
    expect(center.getSubscribedWinIds('yuna', 'test:broadcast')?.has(bindingA.yunaWinId)).toBe(false);

    yuna.broadcastToYunaWindows('test:broadcast', { type: 'delta' });

    expect(winA.webContents.send).not.toHaveBeenCalled();
    expect(winB.webContents.send).toHaveBeenCalledTimes(1);
  });

  it('显式 winIds 定向优先于订阅表', () => {
    // info 两个平台窗口，仅 A 订阅
    const winA = createFakeWindow(1);
    const winB = createFakeWindow(2);
    const bindingA = yuna.registerYunaPlatformWindow(
      asWindow(winA),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );
    const bindingB = yuna.registerYunaPlatformWindow(
      asWindow(winB),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );
    yuna.subscribeYunaWindowTopic(bindingA.yunaWinId, 'test:broadcast');

    yuna.broadcastToYunaWindows(
      'test:broadcast',
      { type: 'delta' },
      { winIds: new Set([bindingB.yunaWinId]) },
    );

    expect(winA.webContents.send).not.toHaveBeenCalled();
    expect(winB.webContents.send).toHaveBeenCalledTimes(1);
  });

  it('按调用方 webContents 订阅，未登记窗口不建立订阅', () => {
    // info 一个平台窗口
    const win = createFakeWindow(42);
    const binding = yuna.registerYunaPlatformWindow(
      asWindow(win),
      'terminal',
      'http://127.0.0.1:3000/index.html',
    );

    expect(yuna.subscribeYunaWindowTopicBySender(42, 'test:broadcast')).toBe(binding.yunaWinId);
    expect(yuna.subscribeYunaWindowTopicBySender(999, 'test:broadcast')).toBeNull();

    yuna.broadcastToYunaWindows('test:broadcast', { type: 'delta' });

    expect(win.webContents.send).toHaveBeenCalledTimes(1);
  });
});
