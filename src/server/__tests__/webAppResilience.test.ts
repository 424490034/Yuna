/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** 功能模块桩 */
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

/** 操作结果记录 */
interface ResultEntry {
  /** 操作范围 */
  scope: string;
  /** 是否成功 */
  ok: boolean;
  /** 详情 */
  detail: string;
}

/**
 * 创建功能模块桩
 * @returns 功能模块
 */
const createFeature = (): FeatureStub => ({
  init: jest.fn(),
  activate: jest.fn(async () => undefined),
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

/** 请求 mock */
const request = jest.fn();

/**
 * 清空微任务队列
 */
const flush = async () => {
  for (let index = 0; index < 40; index += 1) {
    await Promise.resolve();
  }
};

beforeAll(() => {
  document.body.innerHTML = `
    <div id="engine-status"><span id="engine-text"></span></div>
    <div id="app-alert" hidden></div>
    <div id="app-notice" hidden></div>
    <div id="app-page"></div>
    <button id="refresh-all" type="button">刷新</button>
    <div id="auth-gate" hidden><div id="auth-error"></div></div>
    <button id="admin-tab" hidden type="button">管理</button>
    <div class="tab" data-tab="download">下载</div>
    <div class="tab" data-tab="media">媒体</div>
    <div class="tab-panel" data-panel="download"></div>
    <div class="tab-panel" data-panel="media"></div>
    <span id="stat-download"></span>
    <span id="stat-upload"></span>
    <span id="stat-active"></span>
    <span id="stat-waiting"></span>
    <span id="stat-stopped"></span>
  `;
  window.localStorage.clear();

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
    withBase: (value: string) => value,
    loginOperator: jest.fn(async () => undefined),
    loginLdap: jest.fn(async () => undefined),
    logout: jest.fn(async () => undefined),
    request,
  };

  request.mockImplementation((url: string) => {
    if (url === '/api/health') {
      return Promise.resolve({ engine: { reachable: true, version: 'test' } });
    }
    return Promise.resolve({ stats: { numActive: 1 } });
  });

  (window as unknown as { YunaApi: unknown }).YunaApi = api;
  (window as unknown as { YunaUi: unknown }).YunaUi = {
    setStatus: jest.fn(),
    showError: jest.fn((element: HTMLElement | null, message: string) => {
      if (element) {
        element.textContent = message;
        element.hidden = false;
      }
    }),
    clearError: jest.fn((element: HTMLElement | null) => {
      if (element) {
        element.textContent = '';
        element.hidden = true;
      }
    }),
    renderStats: jest.fn(),
    setLoading: jest.fn((element: HTMLElement | null, loading: boolean) => {
      if (element) {
        element.setAttribute('aria-busy', loading ? 'true' : 'false');
      }
    }),
    recordResult: jest.fn((scope: string, ok: boolean, detail: string) => {
      const target = window as unknown as { YunaUiResults?: ResultEntry[] };
      target.YunaUiResults = target.YunaUiResults ?? [];
      target.YunaUiResults.push({ scope, ok, detail });
    }),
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

describe('web app 错误与加载态', () => {
  beforeEach(() => {
    (window as unknown as { YunaUiResults?: ResultEntry[] }).YunaUiResults = [];
    features.tasks.refresh.mockReset();
    features.tasks.refresh.mockResolvedValue(undefined);
    features.notifications.refreshUnread.mockReset();
    features.notifications.refreshUnread.mockResolvedValue(undefined);
  });

  it('刷新成功时提示并记录成功结果', async () => {
    await flush();
    document.getElementById('refresh-all')?.click();
    await flush();

    expect(document.getElementById('app-notice')?.textContent).toBe('已刷新');
    const results = (window as unknown as { YunaUiResults: ResultEntry[] })
      .YunaUiResults;
    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scope: 'refreshAll', ok: true }),
      ]),
    );
  });

  it('任务查询失败时保留错误并展示失败提示', async () => {
    await flush();
    const error = new Error('query failed');
    features.tasks.refresh.mockRejectedValue(error);
    document.getElementById('refresh-all')?.click();
    await flush();

    const alert = document.getElementById('app-alert');
    expect(alert?.hidden).toBe(false);
    expect(alert?.textContent).toBe('部分任务操作失败');
    expect(document.getElementById('app-notice')?.textContent).toBe(
      '部分任务操作失败',
    );
    const results = (window as unknown as { YunaUiResults: ResultEntry[] })
      .YunaUiResults;
    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ scope: 'refreshAll', ok: false }),
      ]),
    );
    expect(
      (document.getElementById('refresh-all') as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('刷新期间维护挂载区域忙碌状态', async () => {
    await flush();
    document.getElementById('refresh-all')?.click();
    const page = document.getElementById('app-page');
    expect(page?.getAttribute('aria-busy')).toBe('true');
    await flush();
    expect(page?.getAttribute('aria-busy')).toBe('false');
  });

  it('语言切换后重新刷新动态内容', async () => {
    await flush();
    features.tasks.refresh.mockClear();
    window.dispatchEvent(
      new CustomEvent('yuna:locale-changed', { detail: { locale: 'en' } }),
    );
    await flush();
    expect(features.tasks.refresh).toHaveBeenCalled();
  });
});
