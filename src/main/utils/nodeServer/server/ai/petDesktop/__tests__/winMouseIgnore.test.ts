// info 桌宠窗口控制单测：实体小窗创建、鼠标穿透切换、状态快照
// info electron 窗口与屏幕全部 mock（含 ipcMain 供鼠标守卫注册通道）
jest.mock('electron', () => ({
  BrowserWindow: jest.fn(),
  screen: {
    getPrimaryDisplay: jest.fn(),
    getDisplayNearestPoint: jest.fn(() => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } })),
    getCursorScreenPoint: jest.fn(() => ({ x: 0, y: 0 })),
  },
  ipcMain: {
    on: jest.fn(),
    handle: jest.fn(),
    removeHandler: jest.fn(),
    removeAllListeners: jest.fn(),
  },
}));

// info 避开主进程入口真实初始化
jest.mock('../../../../../../main', () => ({
  PreloadPath: '/tmp/preload.js',
  KKDesktopPath: 'http://127.0.0.1:3000/index.html?hashRouter=kkDesktop',
}));

// info ide 事件桥替换为桩（避免拉起真实轮询与设置快照推送）
jest.mock('../../../../../../utils/petDesktop/petIdeEventBridge', () => ({
  registerPetWindow: jest.fn(),
  initPetIdeEventBridge: jest.fn(),
  pushPetSettingsSnapshot: jest.fn(),
  pushCurrentWorkState: jest.fn(),
  setPetWindowsProvider: jest.fn(),
}));

/** 工作区桩（1920×1040，任务栏预留 40px） */
const WORK_AREA = { x: 0, y: 0, width: 1920, height: 1040 };

/** 假窗口实例形状 */
type FakeWindow = {
  /** 加载地址 */
  loadURL: jest.Mock<void, [string]>;
  /** 一次性事件 */
  once: jest.Mock<void, [string, () => void]>;
  /** 常驻事件 */
  on: jest.Mock<void, [string, () => void]>;
  /** 设置透明度 */
  setOpacity: jest.Mock<void, [number]>;
  /** 显示窗口 */
  show: jest.Mock<void, []>;
  /** 聚焦窗口 */
  focus: jest.Mock<void, []>;
  /** 可见状态 */
  isVisible: jest.Mock<boolean, []>;
  /** 当前边界 */
  getBounds: jest.Mock<{ x: number; y: number; width: number; height: number }, []>;
  /** 置顶设置 */
  setAlwaysOnTop: jest.Mock<void, [boolean, string]>;
  /** 任务栏隐藏设置 */
  setSkipTaskbar: jest.Mock<void, [boolean]>;
  /** 窗口边界设置 */
  setBounds: jest.Mock<void, [unknown]>;
  /** 关闭窗口 */
  close: jest.Mock<void, []>;
  /** 渲染进程通道（推送看板布局等） */
  webContents: { send: jest.Mock<void, [string, unknown]> };
  /** 鼠标穿透设置 */
  setIgnoreMouseEvents: jest.Mock<void, [boolean, { forward: boolean }]>;
  /** 存活状态 */
  isDestroyed: jest.Mock<boolean, []>;
};

/** 创建假窗口 */
const createFakeWindow = (): FakeWindow => ({
  loadURL: jest.fn(),
  once: jest.fn(),
  on: jest.fn(),
  setOpacity: jest.fn(),
  show: jest.fn(),
  focus: jest.fn(),
  isVisible: jest.fn(() => true),
  getBounds: jest.fn(() => ({ ...WORK_AREA })),
  setAlwaysOnTop: jest.fn(),
  setSkipTaskbar: jest.fn(),
  setBounds: jest.fn(),
  close: jest.fn(),
  webContents: { send: jest.fn() },
  setIgnoreMouseEvents: jest.fn(),
  isDestroyed: jest.fn(() => false),
});

/** electron mock 引用（resetModules 后随用例刷新） */
let electronMock: {
  /** 窗口构造器 mock */
  BrowserWindow: jest.Mock;
  /** 屏幕 mock */
  screen: {
    getPrimaryDisplay: jest.Mock;
    getDisplayNearestPoint: jest.Mock;
    getCursorScreenPoint: jest.Mock;
  };
  /** 主进程 IPC mock */
  ipcMain: {
    on: jest.Mock;
    handle: jest.Mock;
  };
};

/** 假窗口引用 */
let fakeWin: FakeWindow;

/** 每用例独立模块实例（win.ts 内部为模块级单例） */
let winModule: typeof import('../../../../../routerWin/kkDesktop/win');

beforeEach(async () => {
  fakeWin = createFakeWindow();
  electronMock = jest.requireMock('electron');
  electronMock.screen.getPrimaryDisplay.mockReturnValue({ workArea: WORK_AREA });
  electronMock.BrowserWindow.mockClear();
  // info IPC 监听/处理器 mock 调用记录必须清空，避免 find 命中上一用例模块实例的闭包
  electronMock.ipcMain.on.mockClear();
  electronMock.ipcMain.handle.mockClear();
  electronMock.BrowserWindow.mockImplementation((options: { x: number; y: number; width: number; height: number }) => {
    // info 窗口创建后 getBounds 返回构造时的实体小窗边界，供状态/拖动用例断言
    fakeWin.getBounds.mockReturnValue({
      x: options.x,
      y: options.y,
      width: options.width,
      height: options.height,
    });
    return fakeWin;
  });
  // info 隔离模块注册表动态加载被测模块，保证每个用例拿到全新单例
  await jest.isolateModulesAsync(async () => {
    winModule = await import('../../../../../routerWin/kkDesktop/win');
  });
});

describe('createKKDesktopWin（经 openKKDesktopWin 触发）', () => {
  it('窗口为工作区内的实体小窗（尺寸受限且坐标有限）', () => {
    winModule.openKKDesktopWin();
    /** BrowserWindow 构造入参 */
    const options = electronMock.BrowserWindow.mock.calls[0][0];
    // info 桌宠已改为实体小窗：不铺满工作区，但尺寸必须为正且不超过工作区
    expect(options.width).toBeGreaterThan(0);
    expect(options.height).toBeGreaterThan(0);
    expect(options.width).toBeLessThanOrEqual(WORK_AREA.width);
    expect(options.height).toBeLessThanOrEqual(WORK_AREA.height);
    // info 初始坐标按角落铺放，必须是有限数值
    expect(Number.isFinite(options.x)).toBe(true);
    expect(Number.isFinite(options.y)).toBe(true);
  });

  it('保留透明/置顶/不进任务栏/无阴影且不可调整尺寸', () => {
    winModule.openKKDesktopWin();
    const options = electronMock.BrowserWindow.mock.calls[0][0];
    expect(options.transparent).toBe(true);
    expect(options.alwaysOnTop).toBe(true);
    expect(options.skipTaskbar).toBe(true);
    expect(options.hasShadow).toBe(false);
    expect(options.frame).toBe(false);
    expect(options.resizable).toBe(false);
    // info 实体小窗支持拖动
    expect(options.movable).toBe(true);
  });

  it('就绪后重申初始鼠标穿透（小窗空白区不拦截点击）', () => {
    winModule.openKKDesktopWin();
    // info 触发 ready-to-show
    const readyCall = fakeWin.once.mock.calls.find(
      ([event]) => event === 'ready-to-show',
    );
    expect(readyCall).toBeDefined();
    (readyCall as unknown as [string, () => void])[1]();
    expect(fakeWin.setIgnoreMouseEvents).toHaveBeenCalledWith(true);
  });

  it('拖动按光标位移移动实体小窗并夹取到工作区', () => {
    winModule.openKKDesktopWin();
    /** 初始窗口边界（构造参数回填） */
    const initial = fakeWin.getBounds();
    /** 拖动开始监听器 */
    const startCall = electronMock.ipcMain.on.mock.calls.find(([channel]) => channel === 'pet:drag-start');
    /** 拖动位移监听器 */
    const moveCall = electronMock.ipcMain.on.mock.calls.find(([channel]) => channel === 'pet:move-window');
    /** 拖动落定处理器 */
    const finishCall = electronMock.ipcMain.handle.mock.calls.find(([channel]) => channel === 'pet:finish-drag');
    expect(startCall).toBeDefined();
    expect(moveCall).toBeDefined();
    expect(finishCall).toBeDefined();

    electronMock.screen.getCursorScreenPoint.mockReturnValue({ x: 1000, y: 500 });
    (startCall as unknown as [string, () => void])[1]();
    electronMock.screen.getCursorScreenPoint.mockReturnValue({ x: 940, y: 520 });
    (moveCall as unknown as [string, () => void])[1]();
    expect(fakeWin.setBounds).toHaveBeenLastCalledWith({
      ...initial,
      x: initial.x - 60,
      y: initial.y + 20,
    });
    (finishCall as unknown as [string, (_event: unknown, finalPoint?: unknown) => unknown])[1](
      null,
      undefined,
    );
  });

  it('显示后重申任务栏隐藏（覆盖 hide→show 后任务栏条目复现）', () => {
    winModule.openKKDesktopWin();
    const readyCall = fakeWin.once.mock.calls.find(
      ([event]) => event === 'ready-to-show',
    );
    expect(readyCall).toBeDefined();
    (readyCall as unknown as [string, () => void])[1]();
    // info 就绪显示即重申一次
    expect(fakeWin.setSkipTaskbar).toHaveBeenCalledWith(true);

    fakeWin.setSkipTaskbar.mockClear();
    // info 触发 show 事件（再次显示场景），应再次重申
    const showCall = fakeWin.on.mock.calls.find(([event]) => event === 'show');
    expect(showCall).toBeDefined();
    (showCall as unknown as [string, () => void])[1]();
    expect(fakeWin.setSkipTaskbar).toHaveBeenCalledWith(true);
  });
});

describe('getKKDesktopStatus', () => {
  it('窗口创建后返回实体小窗 bounds（不覆盖整个工作区）', () => {
    winModule.openKKDesktopWin();
    const status = winModule.getKKDesktopStatus();
    expect(status.exists).toBe(true);
    expect(status.bounds).not.toBeNull();
    expect(status.bounds!.width).toBeLessThan(WORK_AREA.width);
    expect(status.bounds!.height).toBeLessThan(WORK_AREA.height);
    expect(status.bounds!.width).toBeGreaterThan(0);
    expect(status.bounds!.height).toBeGreaterThan(0);
  });

  it('窗口未创建时 exists=false', () => {
    const status = winModule.getKKDesktopStatus();
    expect(status.exists).toBe(false);
    expect(status.bounds).toBeNull();
  });
});
