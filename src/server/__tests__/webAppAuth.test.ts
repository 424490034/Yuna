/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** 登录接口 mock */
const loginOperator = jest.fn(async () => undefined);

/** LDAP 登录接口 mock */
const loginLdap = jest.fn(async () => undefined);

/** 页面刷新 mock */
const reload = jest.fn();

/** 认证状态接口 mock */
const authStatus = jest.fn(async () => ({
  auth: { oidcEnabled: true, ldapEnabled: true },
}));

/** 登录方式接口 mock */
const authProviders = jest.fn(async () => {
  throw new Error('providers down');
});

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
    <div id="auth-gate" hidden>
      <form id="auth-token-form">
        <input id="auth-token" />
        <button id="auth-token-submit" type="submit">登录</button>
      </form>
      <form id="auth-ldap-form" hidden>
        <input id="auth-ldap-username" />
        <input id="auth-ldap-password" />
        <button id="auth-ldap-submit" type="submit">登录</button>
      </form>
      <div id="auth-oidc-row" hidden>
        <a id="auth-oidc-link"></a>
      </div>
      <div id="auth-error" hidden></div>
    </div>
    <div id="app-page" hidden></div>
    <div id="auth-user" hidden></div>
    <button id="logout-button" hidden type="button">退出</button>
    <button id="admin-tab" hidden type="button">管理</button>
    <span id="stat-download"></span>
    <span id="stat-upload"></span>
    <span id="stat-active"></span>
    <span id="stat-waiting"></span>
    <span id="stat-stopped"></span>
  `;
  window.localStorage.clear();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { reload },
  });

  const api = {
    authSession: jest.fn(async () => {
      throw { status: 401, message: 'unauthorized' };
    }),
    authStatus,
    authProviders,
    basePath: () => '/',
    withBase: (path: string) => path,
    loginOperator,
    loginLdap,
    logout: jest.fn(async () => undefined),
    request: jest.fn(async () => ({})),
  };

  (window as unknown as { YunaApi: unknown }).YunaApi = api;
  (window as unknown as { YunaUi: unknown }).YunaUi = {
    setStatus: jest.fn(),
    showError: jest.fn((element: HTMLElement | null, message: string) => {
      if (!element) {
        return;
      }
      element.textContent = message;
      element.hidden = false;
    }),
    clearError: jest.fn((element: HTMLElement | null) => {
      if (!element) {
        return;
      }
      element.textContent = '';
      element.hidden = true;
    }),
    renderStats: jest.fn(),
  };
  (window as unknown as { YunaDialogs: unknown }).YunaDialogs = {};
  (window as unknown as { YunaFeatures: unknown }).YunaFeatures = {};

  jest.useFakeTimers();
  requireWeb('../web/app.js');
});

afterAll(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('web app auth', () => {
  it('未登录时展示登录页且登录方式探测失败不影响令牌登录', async () => {
    await flush();

    expect(document.getElementById('auth-gate')?.hidden).toBe(false);
    expect(document.getElementById('app-page')?.hidden).toBe(true);
    expect(document.getElementById('auth-token-form')?.hidden).toBe(false);
    expect(document.getElementById('auth-error')?.hidden).toBe(true);
    expect(authStatus).toHaveBeenCalledTimes(1);
    expect(authProviders).toHaveBeenCalledTimes(1);
  });

  it('令牌登录失败时展示错误并恢复提交按钮', async () => {
    await flush();
    loginOperator.mockRejectedValueOnce({ message: '令牌无效' });
    const form = document.getElementById('auth-token-form') as HTMLFormElement;
    const token = document.getElementById('auth-token') as HTMLInputElement;
    const submit = document.getElementById(
      'auth-token-submit',
    ) as HTMLButtonElement;
    token.value = ' bad ';

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();

    expect(loginOperator).toHaveBeenCalledWith('bad');
    expect(submit.disabled).toBe(false);
    const error = document.getElementById('auth-error');
    expect(error?.hidden).toBe(false);
    expect(error?.textContent).toBe('令牌无效');
  });

  it('令牌登录成功后刷新页面', async () => {
    await flush();
    loginOperator.mockClear();
    reload.mockClear();
    const form = document.getElementById('auth-token-form') as HTMLFormElement;
    const token = document.getElementById('auth-token') as HTMLInputElement;
    const submit = document.getElementById(
      'auth-token-submit',
    ) as HTMLButtonElement;
    token.value = ' good ';

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();

    expect(loginOperator).toHaveBeenCalledWith('good');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(submit.disabled).toBe(true);
  });

  it('LDAP 登录成功后刷新页面', async () => {
    await flush();
    loginLdap.mockClear();
    reload.mockClear();
    const form = document.getElementById('auth-ldap-form') as HTMLFormElement;
    const username = document.getElementById(
      'auth-ldap-username',
    ) as HTMLInputElement;
    const password = document.getElementById(
      'auth-ldap-password',
    ) as HTMLInputElement;
    username.value = ' alice ';
    password.value = 'secret';

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();

    expect(loginLdap).toHaveBeenCalledWith('alice', 'secret');
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
