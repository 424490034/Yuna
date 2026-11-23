/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** 功能模块结构 */
interface FeatureStub {
  /** 初始化 */
  init: jest.Mock;
  /** 激活 */
  activate: jest.Mock;
  /** 刷新 */
  refresh: jest.Mock;
  /** 刷新未读数 */
  refreshUnread: jest.Mock;
}

/**
 * 创建功能模块桩
 * @returns 功能模块
 */
const createFeature = (): FeatureStub => ({
  init: jest.fn(),
  activate: jest.fn(),
  refresh: jest.fn(async () => undefined),
  refreshUnread: jest.fn(async () => undefined),
});

/** 功能模块桩 */
const features: Record<string, FeatureStub> = {
  download: createFeature(),
  media: createFeature(),
  tasks: createFeature(),
  notifications: createFeature(),
};

/** 退出登录 mock */
const logout = jest.fn(async () => undefined);

/** 页面刷新 mock */
const reload = jest.fn();

/**
 * 清空微任务队列
 */
const flush = async () => {
  for (let index = 0; index < 30; index += 1) {
    await Promise.resolve();
  }
};

beforeAll(() => {
  document.body.innerHTML = `
    <div id="engine-status"><span id="engine-text"></span></div>
    <div id="app-alert" hidden></div>
    <div id="app-notice" hidden></div>
    <button id="refresh-all" type="button">刷新</button>
    <div id="auth-gate"><div id="auth-error"></div></div>
    <div id="app-page"></div>
    <div id="auth-user" hidden></div>
    <button id="logout-button" hidden type="button">退出</button>
    <button id="admin-tab" hidden type="button">管理</button>
    <div class="tab" data-tab="download">下载</div>
    <div class="tab" data-tab="notifications">通知</div>
    <div class="tab-panel" data-panel="download"></div>
    <div class="tab-panel" data-panel="notifications"></div>
    <span id="stat-download"></span>
    <span id="stat-upload"></span>
    <span id="stat-active"></span>
    <span id="stat-waiting"></span>
    <span id="stat-stopped"></span>
  `;
  window.localStorage.clear();
  window.localStorage.setItem('yuna.headless.tab', 'notifications');
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { reload },
  });

  const api = {
    authSession: jest.fn(async () => ({
      principal: {
        id: 'operator',
        kind: 'operator',
        username: 'operator',
        displayName: 'Operator',
        roles: ['operator'],
      },
    })),
    authStatus: jest.fn(async () => ({
      auth: { oidcEnabled: false, ldapEnabled: false },
    })),
    authProviders: jest.fn(async () => ({
      providers: { oidc: false, ldap: false },
    })),
    basePath: () => '/',
    withBase: (path: string) => path,
    loginOperator: jest.fn(async () => undefined),
    loginLdap: jest.fn(async () => undefined),
    logout,
    request: jest.fn(async (url: string) => {
      if (url === '/api/health') {
        return { engine: { reachable: true, version: 'test' } };
      }
      return { stats: { numActive: 1 } };
    }),
  };

  (window as unknown as { YunaApi: unknown }).YunaApi = api;
  (window as unknown as { YunaUi: unknown }).YunaUi = {
    setStatus: jest.fn(),
    showError: jest.fn(),
    clearError: jest.fn(),
    renderStats: jest.fn(),
  };
  (window as unknown as { YunaDialogs: unknown }).YunaDialogs = {};
  (window as unknown as { YunaFeatures: unknown }).YunaFeatures = features;

  jest.useFakeTimers();
  requireWeb('../web/app.js');
});

afterAll(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('web app polling', () => {
  it('恢复可见时刷新全部数据', async () => {
    await flush();
    features.tasks.refresh.mockClear();

    document.dispatchEvent(new Event('visibilitychange'));
    await flush();

    expect(features.tasks.refresh).toHaveBeenCalled();
  });

  it('轮询第三次时刷新通知列表', async () => {
    await flush();
    features.notifications.refresh.mockClear();

    for (let index = 0; index < 3; index += 1) {
      jest.advanceTimersByTime(4000);
      await flush();
    }

    expect(features.notifications.refresh).toHaveBeenCalledTimes(1);
  });

  it('退出登录后调用接口并刷新页面', async () => {
    await flush();
    const logoutButton = document.getElementById(
      'logout-button',
    ) as HTMLButtonElement;

    logoutButton.click();
    await flush();

    expect(logout).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(logoutButton.disabled).toBe(true);
  });
});
