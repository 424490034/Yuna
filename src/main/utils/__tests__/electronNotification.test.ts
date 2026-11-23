import { winNotification, __resetNotificationWindowsForTest } from '../ElectronNotification';
import { screen } from 'electron';
import { readFileSync } from 'node:fs';

// info 可控的 BrowserWindow 假类：记录实例与事件监听，模拟 close/closed 语义
const instances: FakeWindowInstance[] = [];

interface FakeWindowInstance {
  id: number;
  loadURL: jest.Mock;
  showInactive: jest.Mock;
  destroy: jest.Mock;
  isDestroyed: jest.Mock;
  setPosition: jest.Mock;
  handlers: Map<string, Array<(...args: unknown[]) => void>>;
  on: jest.Mock;
}

/** 构造假窗口实例（模拟 closed 事件在 destroy 时触发） */
function createFakeWindow(): FakeWindowInstance {
  const win: FakeWindowInstance = {
    id: instances.length + 1,
    loadURL: jest.fn(() => Promise.resolve()),
    showInactive: jest.fn(),
    isDestroyed: jest.fn(() => false),
    setPosition: jest.fn(),
    handlers: new Map(),
    on: jest.fn((event: string, listener: (...args: unknown[]) => void) => {
      const list = win.handlers.get(event) ?? [];
      list.push(listener);
      win.handlers.set(event, list);
    }),
    destroy: jest.fn(() => {
      win.isDestroyed.mockReturnValue(true);
      (win.handlers.get('closed') ?? []).forEach((fn) => fn());
    }),
  };
  instances.push(win);
  return win;
}

jest.mock('electron', () => ({
  Notification: jest.fn(),
  // info BrowserWindow 以 jest.fn 构造器形式暴露，每次调用产出假窗口实例
  BrowserWindow: jest.fn().mockImplementation(() => createFakeWindow()),
  screen: {
    getCursorScreenPoint: jest.fn(() => ({ x: 0, y: 0 })),
    getDisplayNearestPoint: jest.fn(() => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    })),
    getPrimaryDisplay: jest.fn(() => ({
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    })),
  },
}));

jest.mock('../logger', () => {
  const warn = jest.fn();
  return {
    dynamicLogCreate: () => ({ warn }),
    __warn: warn,
  };
});

/** 通知日志告警桩 */
const mockLoggerWarn = (
  jest.requireMock('../logger') as { __warn: jest.Mock }
).__warn;

/** Electron 模块桩 */
const electronMock = jest.requireMock('electron') as {
  BrowserWindow: jest.Mock;
};

jest.mock('../../config/config', () => ({ RESOURCES_PATH_ICON: 'icon.png' }));

jest.mock('node:fs', () => ({
  readFileSync: jest.fn(() => Buffer.from('fake-icon-bytes')),
}));

/** 触发指定窗口的事件监听（模拟 Electron 事件派发） */
function emitWindowEvent(
  win: FakeWindowInstance,
  event: 'close' | 'closed',
  ...args: unknown[]
): void {
  (win.handlers.get(event) ?? []).forEach((fn) => fn(...args));
}

beforeEach(() => {
  __resetNotificationWindowsForTest();
  instances.length = 0;
  mockLoggerWarn.mockClear();
  electronMock.BrowserWindow.mockImplementation(() => createFakeWindow());
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

/** 通知窗创建行为：内联页面加载、静默展示、自动关闭、堆叠上限 */
describe('winNotification 通知窗行为', () => {
  it('创建通知窗口并以 showInactive 展示（不抢焦点）', () => {
    winNotification({ title: '标题', body: '内容' });
    expect(instances).toHaveLength(1);
    expect(instances[0].loadURL).toHaveBeenCalledTimes(1);
    expect(instances[0].showInactive).toHaveBeenCalledTimes(1);
  });

  it('加载的 data: 页面包含转义后的标题与正文', () => {
    winNotification({ title: '标题<x>', body: '内容&"b"' });
    const url = instances[0].loadURL.mock.calls[0][0] as string;
    const html = decodeURIComponent(
      url.replace('data:text/html;charset=utf-8,', ''),
    );
    expect(html).toContain('标题&lt;x&gt;');
    expect(html).toContain('内容&amp;&quot;b&quot;');
  });

  it('图标以 base64 data URL 内联（不引用本地文件路径）', () => {
    winNotification({ title: 'a', body: 'b' });
    const url = instances[0].loadURL.mock.calls[0][0] as string;
    const html = decodeURIComponent(
      url.replace('data:text/html;charset=utf-8,', ''),
    );
    // info 图标读取成功：img src 为 base64 data URL（fake-icon-bytes 的 base64）
    expect(html).toContain('src="data:image/png;base64,ZmFrZS1pY29uLWJ5dGVz"');
    expect(html).not.toContain('src="icon.png"');
    expect(readFileSync).toHaveBeenCalledWith('icon.png');
  });

  it('图标读取失败时页面降级为无图标布局', () => {
    (readFileSync as jest.Mock).mockImplementationOnce(() => {
      throw new Error('file missing');
    });
    winNotification({ title: 'a', body: 'b' });
    const url = instances[0].loadURL.mock.calls[0][0] as string;
    const html = decodeURIComponent(
      url.replace('data:text/html;charset=utf-8,', ''),
    );
    expect(html).toContain('class="card noIcon"');
    expect(html).not.toContain('<img');
  });

  it('autoClose 默认开启：到时销毁窗口', () => {
    winNotification({ title: 'a', body: 'b' });
    jest.advanceTimersByTime(5000);
    expect(instances[0].destroy).toHaveBeenCalledTimes(1);
  });

  it('autoClose=false 时不自动销毁', () => {
    winNotification({ title: 'a', body: 'b', autoClose: false });
    jest.advanceTimersByTime(60_000);
    expect(instances[0].destroy).not.toHaveBeenCalled();
  });

  it('screen 异常时安全降级仍可发送', () => {
    (screen.getCursorScreenPoint as jest.Mock).mockImplementation(() => {
      throw new Error('no screen');
    });
    expect(() => winNotification({ title: 'a', body: 'b' })).not.toThrow();
    expect(instances[0].showInactive).toHaveBeenCalledTimes(1);
  });

  it('超过同时展示上限时销毁最早一条', () => {
    for (let i = 0; i < 5; i += 1) {
      winNotification({ title: `t${i}`, body: 'b' });
    }
    // info 第 5 条入队时淘汰第 1 条（队尾最旧），淘汰走 destroy 不触发 close
    expect(instances[0].destroy).toHaveBeenCalledTimes(1);
    expect(instances).toHaveLength(5);
  });

  it('窗口销毁后从激活列表移除并重排剩余通知', () => {
    winNotification({ title: 't0', body: 'b' });
    winNotification({ title: 't1', body: 'b' });
    // info 手动触发 t0 的 closed（模拟窗口销毁完成）
    emitWindowEvent(instances[0], 'closed');
    expect(instances[1].setPosition).toHaveBeenCalledTimes(1);
  });
});

/** 通知窗失败降级：创建/展示/加载失败均记录日志且不向外抛出 */
describe('winNotification 失败降级', () => {
  it('窗口创建失败时记录告警且不向外抛出', () => {
    electronMock.BrowserWindow.mockImplementationOnce(() => {
      throw new Error('no window');
    });

    expect(() => winNotification({ title: 'a', body: 'b' })).not.toThrow();
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      '[winNotification] 通知窗展示失败',
      expect.any(Error),
    );
    expect(instances).toHaveLength(0);
  });

  it('窗口初始化失败时销毁已创建窗口并记录告警', () => {
    electronMock.BrowserWindow.mockImplementationOnce(() => {
      const win = createFakeWindow();
      win.showInactive.mockImplementationOnce(() => {
        throw new Error('show failed');
      });
      return win;
    });

    expect(() => winNotification({ title: 'a', body: 'b' })).not.toThrow();
    expect(instances[0].destroy).toHaveBeenCalledTimes(1);
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      '[winNotification] 通知窗初始化失败',
      expect.any(Error),
    );
  });

  it('通知页面加载失败时记录告警且不向外抛出', async () => {
    electronMock.BrowserWindow.mockImplementationOnce(() => {
      const win = createFakeWindow();
      win.loadURL.mockImplementationOnce(() =>
        Promise.reject(new Error('load failed')),
      );
      return win;
    });

    expect(() => winNotification({ title: 'a', body: 'b' })).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      '[winNotification] 通知页加载失败',
      expect.any(Error),
    );
  });
});

/** 点击链路：页面 window.close 触发主进程 close 拦截并回调 */
describe('winNotification 点击链路', () => {
  it('传 onClick 时订阅 close 事件并触发回调（携带窗口 id）', () => {
    const onClick = jest.fn();
    winNotification({ title: 'a', body: 'b', onClick });
    const win = instances[0];
    expect(win.on).toHaveBeenCalledWith('close', expect.any(Function));
    emitWindowEvent(win, 'close', { preventDefault: jest.fn() });
    expect(onClick).toHaveBeenCalledWith(win.id);
  });

  it('点击回调抛错时不向外传播', () => {
    winNotification({
      title: 'a',
      body: 'b',
      onClick: () => {
        throw new Error('boom');
      },
    });
    expect(() =>
      emitWindowEvent(instances[0], 'close', { preventDefault: jest.fn() }),
    ).not.toThrow();
  });

  it('未传 onClick 时不订阅 close 事件（仅自动关闭）', () => {
    winNotification({ title: 'a', body: 'b' });
    const closeSubscribed = instances[0].on.mock.calls.some(
      ([event]) => event === 'close',
    );
    expect(closeSubscribed).toBe(false);
  });
});
