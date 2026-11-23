/**
 * @jest-environment jsdom
 */
import { createRequire } from 'node:module';

/** 以 CommonJS 方式加载 Web 脚本 */
const requireWeb = createRequire(__filename);

/** 应用上下文结构 */
interface AppContext {
  /** 全局提示 */
  notify: (message: string) => void;
  /** 统一错误处理 */
  reportError: (error: unknown, element: HTMLElement | null, fallback: string) => void;
  /** 刷新统计 */
  refreshStats: () => Promise<void>;
  /** 刷新任务 */
  refreshTasks: () => Promise<unknown>;
  /** 刷新全部 */
  refreshAll: () => Promise<void>;
}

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

/** 请求 mock */
const request = jest.fn();

/** 应用上下文 */
let context: AppContext | null = null;

/** 状态写入 mock */
const setStatus = jest.fn();

/**
 * 创建功能模块桩
 * @returns 功能模块
 */
const createFeature = (): FeatureStub => ({
  init: jest.fn((next: AppContext) => {
    context = next;
  }),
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
    <div id="auth-gate"></div>
    <div id="app-page"></div>
    <button id="admin-tab" hidden type="button">管理</button>
    <div class="tab" data-tab="download">下载</div>
    <div class="tab" data-tab="media">媒体</div>
    <div class="tab-panel" data-panel="download"></div>
    <div class="tab-panel" data-panel="media"></div>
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
    authStatus: jest.fn(async () => ({ auth: { oidcEnabled: false, ldapEnabled: false } })),
    authProviders: jest.fn(async () => ({ providers: { oidc: false, ldap: false } })),
    basePath: () => '/',
    withBase: (path: string) => path,
    loginOperator: jest.fn(async () => undefined),
    loginLdap: jest.fn(async () => undefined),
    logout: jest.fn(async () => undefined),
    request,
  };
  request.mockImplementation((url: string) => {
    if (url === '/api/health') {
      return Promise.reject(new Error('offline'));
    }
    if (url === '/api/stats') {
      return Promise.reject({ status: 401, message: 'unauthorized' });
    }
    return Promise.resolve({});
  });

  (window as unknown as { YunaApi: unknown }).YunaApi = api;
  (window as unknown as { YunaUi: unknown }).YunaUi = {
    setStatus,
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
  (window as unknown as { YunaFeatures: unknown }).YunaFeatures = features;

  jest.useFakeTimers();
  requireWeb('../web/app.js');
});

afterAll(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('web app behavior', () => {
  it('启动后回填身份并按权限显示管理入口', async () => {
    await flush();

    const adminTab = document.getElementById('admin-tab');
    expect(adminTab?.hidden).toBe(false);
    expect(document.getElementById('auth-gate')?.hidden).toBe(true);
    expect(document.getElementById('app-page')?.hidden).toBe(false);
    expect(features.tasks.activate).toHaveBeenCalled();
    expect(features.notifications.refreshUnread).toHaveBeenCalled();
  });

  it('健康检查失败时展示服务不可用状态', async () => {
    await flush();

    expect(setStatus).toHaveBeenCalledWith(
      document.getElementById('engine-status'),
      document.getElementById('engine-text'),
      'error',
      '服务不可用',
    );
  });

  it('401 错误提示访问令牌并写入局部错误容器', () => {
    const appAlert = document.getElementById('app-alert');
    const localError = document.createElement('div');
    expect(context).not.toBeNull();

    context?.reportError({ status: 401, message: 'unauthorized' }, localError, '兜底');

    expect(setStatus).toHaveBeenCalledWith(
      document.getElementById('engine-status'),
      document.getElementById('engine-text'),
      'warn',
      '需要访问令牌',
    );
    expect(appAlert?.textContent).toBe(
      '访问令牌缺失或不正确，请在设置中填写后重试',
    );
    expect(appAlert?.hidden).toBe(false);
    expect(localError.textContent).toBe('unauthorized');
    expect(localError.hidden).toBe(false);
  });

  it('无错误信息时使用兜底文案', () => {
    const alertElement = document.getElementById('app-alert');

    context?.reportError({}, alertElement, '兜底提示');

    expect(alertElement?.textContent).toBe('兜底提示');
  });

  it('点击标签页时激活对应模块并持久化', async () => {
    await flush();
    const mediaTab = document.querySelector<HTMLElement>('.tab[data-tab="media"]');
    expect(mediaTab).not.toBeNull();

    mediaTab?.click();
    await flush();

    expect(features.media.activate).toHaveBeenCalled();
    expect(window.localStorage.getItem('yuna.headless.tab')).toBe('media');
    expect(document.querySelector<HTMLElement>('[data-panel="media"]')?.hidden).toBe(
      false,
    );
    expect(
      document.querySelector<HTMLElement>('[data-panel="download"]')?.hidden,
    ).toBe(true);
  });

  it('手动刷新后提示并在超时后隐藏', async () => {
    await flush();
    document.getElementById('refresh-all')?.click();
    await flush();

    const notice = document.getElementById('app-notice');
    expect(notice?.hidden).toBe(false);
    expect(notice?.textContent).toBe('已刷新');
    expect(features.tasks.refresh).toHaveBeenCalled();

    jest.advanceTimersByTime(4000);
    await flush();
    expect(notice?.hidden).toBe(true);
    expect(notice?.textContent).toBe('');
    jest.clearAllTimers();
  });
});
