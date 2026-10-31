// info 媒体权限策略单测：本应用页面放行、外部来源与其他权限拒绝、macOS 分支不抛错
import type { Session, WebContents } from 'electron';
import {
  attachMediaPermissionPolicy,
  evaluateMediaPermission,
  isAppPageUrl,
} from './mediaPermissionPolicy';

/** 权限请求处理器签名 */
type RequestHandler = (
  webContents: WebContents,
  permission: string,
  callback: (granted: boolean) => void,
  details: { requestingUrl: string },
) => void;

/** 权限检查处理器签名 */
type CheckHandler = (webContents: WebContents | null, permission: string) => boolean;

/** 测试用假会话（仅记录注册的处理器） */
interface FakeSession {
  /** 已注册的请求处理器 */
  requestHandler: RequestHandler | null;
  /** 已注册的检查处理器 */
  checkHandler: CheckHandler | null;
  /** 注册请求处理器 */
  setPermissionRequestHandler: (handler: RequestHandler | null) => void;
  /** 注册检查处理器 */
  setPermissionCheckHandler: (handler: CheckHandler | null) => void;
}

/** 创建假会话 */
const createFakeSession = (): FakeSession => {
  const fake: FakeSession = {
    requestHandler: null,
    checkHandler: null,
    setPermissionRequestHandler: (handler) => {
      fake.requestHandler = handler;
    },
    setPermissionCheckHandler: (handler) => {
      fake.checkHandler = handler;
    },
  };
  return fake;
};

/** 创建仅暴露 getURL 的假 webContents */
const createWebContents = (url: string): WebContents =>
  ({ getURL: () => url } as unknown as WebContents);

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

describe('evaluateMediaPermission', () => {
  it('允许本应用页面的 media 与 mediaKeySystem', () => {
    expect(
      evaluateMediaPermission({
        permission: 'media',
        requestingUrl: APP_URL,
        isAppWindow: true,
      }),
    ).toBe(true);
    expect(
      evaluateMediaPermission({
        permission: 'mediaKeySystem',
        requestingUrl: APP_URL,
        isAppWindow: true,
      }),
    ).toBe(true);
  });

  it('拒绝非本应用窗口的请求', () => {
    expect(
      evaluateMediaPermission({
        permission: 'media',
        requestingUrl: APP_URL,
        isAppWindow: false,
      }),
    ).toBe(false);
  });

  it('拒绝外部来源与媒体之外的权限', () => {
    expect(
      evaluateMediaPermission({
        permission: 'media',
        requestingUrl: 'https://example.com/',
        isAppWindow: true,
      }),
    ).toBe(false);
    expect(
      evaluateMediaPermission({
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
