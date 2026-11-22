/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/**
 * 清空微任务队列
 */
const flush = async () => {
  for (let index = 0; index < 30; index += 1) {
    await Promise.resolve();
  }
};

/**
 * 以指定认证异常启动应用
 * @param error 认证接口异常
 * @returns 认证错误容器
 */
const startAppWithAuthError = (error: unknown): HTMLElement => {
  document.body.innerHTML = `
    <div id="engine-status"><span id="engine-text"></span></div>
    <div id="app-alert" hidden></div>
    <div id="app-notice" hidden></div>
    <button id="refresh-all" type="button">刷新</button>
    <div id="auth-gate">
      <div id="auth-oidc-row" hidden><a id="auth-oidc-link"></a></div>
      <form id="auth-ldap-form" hidden></form>
      <div id="auth-error" hidden></div>
    </div>
    <div id="app-page"></div>
    <div id="auth-user" hidden></div>
    <button id="logout-button" hidden type="button">退出</button>
    <button id="admin-tab" hidden type="button">管理</button>
  `;
  window.localStorage.clear();

  const api = {
    authSession: jest.fn(async () => {
      throw error;
    }),
    authStatus: jest.fn(async () => ({ auth: {} })),
    authProviders: jest.fn(async () => ({ providers: {} })),
    basePath: () => '/',
    withBase: (path: string) => path,
    loginOperator: jest.fn(async () => undefined),
    loginLdap: jest.fn(async () => undefined),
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
    clearError: jest.fn(),
    renderStats: jest.fn(),
  };
  (window as unknown as { YunaDialogs: unknown }).YunaDialogs = {};
  (window as unknown as { YunaFeatures: unknown }).YunaFeatures = {};

  jest.resetModules();
  requireWeb('../web/app.js');
  return document.getElementById('auth-error') as HTMLElement;
};

/** 认证异常与预期文案 */
const cases: Array<[unknown, string]> = [
  [{ status: 500, message: '认证服务异常' }, '认证服务异常'],
  [{ status: 500 }, '认证失败'],
];

describe.each(cases)('web app 认证异常 %#', (error, expected) => {
  it(`非 401 异常展示「${expected}」并停留在登录页`, async () => {
    const authError = startAppWithAuthError(error);

    await flush();

    expect(document.getElementById('auth-gate')?.hidden).toBe(false);
    expect(document.getElementById('app-page')?.hidden).toBe(true);
    expect(authError.hidden).toBe(false);
    expect(authError.textContent).toBe(expected);
  });
});
