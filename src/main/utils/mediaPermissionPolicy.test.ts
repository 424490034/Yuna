// info 应用权限策略单测：本应用页面放行媒体捕获/剪贴板、外部来源与其他权限拒绝、macOS 分支不抛错
import type { Session, WebContents } from 'electron';
import { desktopCapturer } from 'electron';
import {
  attachMediaPermissionPolicy,
  evaluateAppPermission,
  isAppPageUrl,
  isAppTopLevelWindow,
} from './mediaPermissionPolicy';

// info 屏幕捕获源桩（getDisplayMedia 处理器用）
jest.mock('electron', () => ({
  desktopCapturer: {
    getSources: jest.fn(),
  },
}));

/** 权限请求处理器签名 */
type RequestHandler = (
  webContents: WebContents,
  permission: string,
  callback: (granted: boolean) => void,
  details: { requestingUrl: string },
) => void;

/** 权限检查处理器签名 */
type CheckHandler = (webContents: WebContents | null, permission: string) => boolean;

/** 屏幕捕获处理器签名（仅暴露本套件断言所需字段） */
type DisplayMediaHandler = (
  request: { securityOrigin?: string },
  callback: (streams: { video?: unknown } | null) => void,
) => void;

/** 测试用假会话（仅记录注册的处理器） */
interface FakeSession {
  /** 已注册的请求处理器 */
  requestHandler: RequestHandler | null;
  /** 已注册的检查处理器 */
  checkHandler: CheckHandler | null;
  /** 已注册的屏幕捕获处理器 */
  displayMediaHandler: DisplayMediaHandler | null;
  /** 屏幕捕获处理器安装选项 */
  displayMediaOpts: unknown;
  /** 注册请求处理器 */
  setPermissionRequestHandler: (handler: RequestHandler | null) => void;
  /** 注册检查处理器 */
  setPermissionCheckHandler: (handler: CheckHandler | null) => void;
  /** 注册屏幕捕获处理器 */
  setDisplayMediaRequestHandler: (
    handler: DisplayMediaHandler | null,
    opts?: unknown,
  ) => void;
}

/** 创建假会话 */
const createFakeSession = (): FakeSession => {
  const fake: FakeSession = {
    requestHandler: null,
    checkHandler: null,
    displayMediaHandler: null,
    displayMediaOpts: undefined,
    setPermissionRequestHandler: (handler) => {
      fake.requestHandler = handler;
    },
    setPermissionCheckHandler: (handler) => {
      fake.checkHandler = handler;
    },
    setDisplayMediaRequestHandler: (handler, opts) => {
      fake.displayMediaHandler = handler;
      fake.displayMediaOpts = opts;
    },
  };
  return fake;
};

/** 创建仅暴露 getURL 的假 webContents */
const createWebContents = (url: string): WebContents =>
  ({ getURL: () => url } as unknown as WebContents);

/** 创建带 webContents 类型与地址的假 webContents */
const createTypedWebContents = (
  url: string,
  type: string,
): WebContents =>
  ({ getURL: () => url, getType: () => type } as unknown as WebContents);

/** 本应用 IDE 页面地址 */
const APP_URL = 'http://127.0.0.1:3000/packages/ide/ide.html';

/** 等待微任务与 Promise 链结算 */
const flushAsync = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('isAppPageUrl', () => {
  it('放行开发服务器与本地文件地址', () => {
    expect(isAppPageUrl(APP_URL)).toBe(true);
    expect(isAppPageUrl('http://localhost:3000/index.html')).toBe(true);
    expect(isAppPageUrl('file:///opt/app/index.html')).toBe(true);
  });

  it('拒绝外部来源', () => {
    expect(isAppPageUrl('https://example.com/')).toBe(false);
    expect(isAppPageUrl('http://evil.localhost.evil.com/')).toBe(false);
  });
});

describe('isAppTopLevelWindow', () => {
  it('顶层 window 视为应用窗口（壁纸/录音等非 yuna 窗口）', () => {
    expect(isAppTopLevelWindow(createTypedWebContents(APP_URL, 'window'))).toBe(true);
    expect(isAppTopLevelWindow(createTypedWebContents(APP_URL, 'webview'))).toBe(false);
    expect(isAppTopLevelWindow(createWebContents(APP_URL))).toBe(false);
    expect(isAppTopLevelWindow(null)).toBe(false);
  });
});

describe('evaluateAppPermission', () => {
  it('允许本应用页面的媒体捕获与剪贴板权限', () => {
    expect(
      evaluateAppPermission({
        permission: 'media',
        requestingUrl: APP_URL,
        isAppWindow: true,
      }),
    ).toBe(true);
    expect(
      evaluateAppPermission({
        permission: 'mediaKeySystem',
        requestingUrl: APP_URL,
        isAppWindow: true,
      }),
    ).toBe(true);
    expect(
      evaluateAppPermission({
        permission: 'display-capture',
        requestingUrl: APP_URL,
        isAppWindow: true,
      }),
    ).toBe(true);
    expect(
      evaluateAppPermission({
        permission: 'clipboard-read',
        requestingUrl: APP_URL,
        isAppWindow: true,
      }),
    ).toBe(true);
    expect(
      evaluateAppPermission({
        permission: 'clipboard-sanitized-write',
        requestingUrl: APP_URL,
        isAppWindow: true,
      }),
    ).toBe(true);
    expect(
      evaluateAppPermission({
        permission: 'fullscreen',
        requestingUrl: APP_URL,
        isAppWindow: true,
      }),
    ).toBe(true);
  });

  it('拒绝非本应用窗口的请求', () => {
    expect(
      evaluateAppPermission({
        permission: 'media',
        requestingUrl: APP_URL,
        isAppWindow: false,
      }),
    ).toBe(false);
  });

  it('拒绝外部来源与媒体之外的权限', () => {
    expect(
      evaluateAppPermission({
        permission: 'media',
        requestingUrl: 'https://example.com/',
        isAppWindow: true,
      }),
    ).toBe(false);
    expect(
      evaluateAppPermission({
        permission: 'geolocation',
        requestingUrl: APP_URL,
        isAppWindow: true,
      }),
    ).toBe(false);
  });
});

describe('attachMediaPermissionPolicy', () => {
  it('macOS 系统授权失败不抛错且仍放行媒体请求', async () => {
    const session = createFakeSession();
    const requestMicrophoneAccess = jest.fn<Promise<boolean>, []>(() =>
      Promise.reject(new Error('denied')),
    );
    const logDebug = jest.fn<void, [string]>();
    attachMediaPermissionPolicy(session as unknown as Session, {
      platform: 'darwin',
      isAppWebContents: () => true,
      requestMicrophoneAccess,
      logDebug,
    });

    const callback = jest.fn<void, [boolean]>();
    session.requestHandler?.(createWebContents(APP_URL), 'media', callback, {
      requestingUrl: APP_URL,
    });
    await flushAsync();

    expect(requestMicrophoneAccess).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith(true);
    expect(logDebug).toHaveBeenCalled();
  });

  it('非 macOS 直接放行且不申请系统授权', () => {
    const session = createFakeSession();
    const requestMicrophoneAccess = jest.fn<Promise<boolean>, []>(() => Promise.resolve(true));
    attachMediaPermissionPolicy(session as unknown as Session, {
      platform: 'win32',
      isAppWebContents: () => true,
      requestMicrophoneAccess,
      logDebug: jest.fn(),
    });

    const callback = jest.fn<void, [boolean]>();
    session.requestHandler?.(createWebContents(APP_URL), 'media', callback, {
      requestingUrl: APP_URL,
    });

    expect(requestMicrophoneAccess).not.toHaveBeenCalled();
    expect(callback).toHaveBeenCalledWith(true);
  });

  it('非 yuna 注册的顶层窗口（壁纸/录音窗口）同样放行媒体请求', () => {
    const session = createFakeSession();
    attachMediaPermissionPolicy(session as unknown as Session, {
      platform: 'win32',
      isAppWebContents: () => false,
      requestMicrophoneAccess: jest.fn<Promise<boolean>, []>(() => Promise.resolve(true)),
      logDebug: jest.fn(),
    });

    const callback = jest.fn<void, [boolean]>();
    session.requestHandler?.(createTypedWebContents(APP_URL, 'window'), 'media', callback, {
      requestingUrl: APP_URL,
    });
    expect(callback).toHaveBeenCalledWith(true);
    expect(session.checkHandler?.(createTypedWebContents(APP_URL, 'window'), 'media')).toBe(true);

    const captureCallback = jest.fn<void, [boolean]>();
    session.requestHandler?.(
      createTypedWebContents(APP_URL, 'window'),
      'display-capture',
      captureCallback,
      { requestingUrl: APP_URL },
    );
    expect(captureCallback).toHaveBeenCalledWith(true);
    expect(
      session.checkHandler?.(createTypedWebContents(APP_URL, 'window'), 'display-capture'),
    ).toBe(true);
  });

  it('webview 访客与非应用来源仍拒绝', () => {
    const session = createFakeSession();
    attachMediaPermissionPolicy(session as unknown as Session, {
      platform: 'win32',
      isAppWebContents: () => false,
      requestMicrophoneAccess: jest.fn<Promise<boolean>, []>(() => Promise.resolve(true)),
      logDebug: jest.fn(),
    });

    const webviewCallback = jest.fn<void, [boolean]>();
    session.requestHandler?.(createTypedWebContents(APP_URL, 'webview'), 'media', webviewCallback, {
      requestingUrl: APP_URL,
    });
    expect(webviewCallback).toHaveBeenCalledWith(false);
    expect(session.checkHandler?.(createTypedWebContents(APP_URL, 'webview'), 'media')).toBe(false);
  });

  it('requestingUrl 为空时回落 webContents 当前地址', () => {
    const session = createFakeSession();
    attachMediaPermissionPolicy(session as unknown as Session, {
      platform: 'win32',
      isAppWebContents: () => true,
      requestMicrophoneAccess: jest.fn<Promise<boolean>, []>(() => Promise.resolve(true)),
      logDebug: jest.fn(),
    });

    const callback = jest.fn<void, [boolean]>();
    session.requestHandler?.(createTypedWebContents(APP_URL, 'window'), 'media', callback, {
      requestingUrl: '',
    });
    expect(callback).toHaveBeenCalledWith(true);
  });

  it('getDisplayMedia：应用来源授予首块屏幕，外部来源拒绝', async () => {
    const getSources = desktopCapturer.getSources as jest.Mock;
    getSources.mockResolvedValue([{ id: 'screen:0', name: 'Screen 1' }]);
    const session = createFakeSession();
    attachMediaPermissionPolicy(session as unknown as Session, {
      platform: 'win32',
      isAppWebContents: () => false,
      requestMicrophoneAccess: jest.fn<Promise<boolean>, []>(() => Promise.resolve(true)),
      logDebug: jest.fn(),
    });

    const appCallback = jest.fn<void, [{ video?: unknown } | null]>();
    session.displayMediaHandler?.({ securityOrigin: 'file://' }, appCallback);
    await flushAsync();
    expect(getSources).toHaveBeenCalledWith({ types: ['screen'] });
    expect(appCallback).toHaveBeenCalledWith({
      video: { id: 'screen:0', name: 'Screen 1' },
    });

    const externalCallback = jest.fn<void, [{ video?: unknown } | null]>();
    session.displayMediaHandler?.({ securityOrigin: 'https://example.com' }, externalCallback);
    expect(externalCallback).toHaveBeenCalledWith(null);
  });

  it('getDisplayMedia：macOS 传入系统选择器选项', () => {
    const session = createFakeSession();
    attachMediaPermissionPolicy(session as unknown as Session, {
      platform: 'darwin',
      isAppWebContents: () => false,
      requestMicrophoneAccess: jest.fn<Promise<boolean>, []>(() => Promise.resolve(true)),
      logDebug: jest.fn(),
    });
    expect(session.displayMediaOpts).toEqual({ useSystemPicker: true });
  });

  it('外部来源与其他权限显式拒绝并记录日志', () => {
    const session = createFakeSession();
    const logDebug = jest.fn<void, [string]>();
    attachMediaPermissionPolicy(session as unknown as Session, {
      platform: 'win32',
      isAppWebContents: () => true,
      requestMicrophoneAccess: jest.fn<Promise<boolean>, []>(() => Promise.resolve(true)),
      logDebug,
    });

    const externalCallback = jest.fn<void, [boolean]>();
    session.requestHandler?.(
      createWebContents('https://example.com/'),
      'media',
      externalCallback,
      { requestingUrl: 'https://example.com/' },
    );
    expect(externalCallback).toHaveBeenCalledWith(false);

    const geolocationCallback = jest.fn<void, [boolean]>();
    session.requestHandler?.(createWebContents(APP_URL), 'geolocation', geolocationCallback, {
      requestingUrl: APP_URL,
    });
    expect(geolocationCallback).toHaveBeenCalledWith(false);

    expect(session.checkHandler?.(createWebContents(APP_URL), 'media')).toBe(true);
    expect(session.checkHandler?.(createWebContents('https://example.com/'), 'media')).toBe(false);
    expect(session.checkHandler?.(null, 'media')).toBe(false);
    expect(logDebug).toHaveBeenCalled();
  });
});
