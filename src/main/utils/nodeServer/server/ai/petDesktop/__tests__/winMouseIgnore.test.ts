// info 桌宠窗口控制单测：全屏覆盖工作区创建、鼠标穿透切换、状态快照
// info electron 窗口与屏幕全部 mock
jest.mock('electron', () => ({
  BrowserWindow: jest.fn(),
  screen: { getPrimaryDisplay: jest.fn() },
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
  setIgnoreMouseEvents: jest.fn(),
  isDestroyed: jest.fn(() => false),
});

/** electron mock 引用（resetModules 后随用例刷新） */
let electronMock: {
  /** 窗口构造器 mock */
  BrowserWindow: jest.Mock;
  /** 屏幕 mock */
  screen: { getPrimaryDisplay: jest.Mock };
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
  electronMock.BrowserWindow.mockImplementation(() => fakeWin);
  // info 隔离模块注册表动态加载被测模块，保证每个用例拿到全新单例
  await jest.isolateModulesAsync(async () => {
    winModule = await import('../../../../../routerWin/kkDesktop/win');
  });
});

describe('createKKDesktopWin（经 openKKDesktopWin 触发）', () => {
  it('窗口尺寸覆盖主屏工作区并对齐工作区原点', () => {
    winModule.openKKDesktopWin();
    /** BrowserWindow 构造入参 */
    const options = electronMock.BrowserWindow.mock.calls[0][0];
    expect(options.x).toBe(WORK_AREA.x);
    expect(options.y).toBe(WORK_AREA.y);
    expect(options.width).toBe(WORK_AREA.width);
    expect(options.height).toBe(WORK_AREA.height);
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
    expect(options.movable).toBe(false);
  });

  it('就绪后开启全屏鼠标穿透（forward 模式保留页面命中检测）', () => {
    winModule.openKKDesktopWin();
    // info 触发 ready-to-show
    const readyCall = fakeWin.once.mock.calls.find(
      ([event]) => event === 'ready-to-show',
    );
    expect(readyCall).toBeDefined();
    (readyCall as unknown as [string, () => void])[1]();
    expect(fakeWin.setIgnoreMouseEvents).toHaveBeenCalledWith(true, {
      forward: true,
    });
  });
});

describe('setKKDesktopWinMouseIgnore', () => {
  it('true 时开启穿透，false 时恢复交互，均带 forward 选项', () => {
    winModule.openKKDesktopWin();
    fakeWin.setIgnoreMouseEvents.mockClear();

    winModule.setKKDesktopWinMouseIgnore(true);
    expect(fakeWin.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true, {
      forward: true,
    });

    winModule.setKKDesktopWinMouseIgnore(false);
    expect(fakeWin.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false, {
      forward: true,
    });
  });

  it('窗口未创建时安全返回状态快照（exists=false）', () => {
    const status = winModule.setKKDesktopWinMouseIgnore(true);
    expect(status.exists).toBe(false);
    expect(fakeWin.setIgnoreMouseEvents).not.toHaveBeenCalled();
  });
});

describe('getKKDesktopStatus', () => {
  it('窗口创建后返回实际 bounds（全屏工作区）', () => {
    winModule.openKKDesktopWin();
    const status = winModule.getKKDesktopStatus();
    expect(status.exists).toBe(true);
    expect(status.bounds).toEqual(WORK_AREA);
  });

  it('窗口未创建时 exists=false', () => {
    const status = winModule.getKKDesktopStatus();
    expect(status.exists).toBe(false);
    expect(status.bounds).toBeNull();
  });
});
