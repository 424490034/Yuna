/**
 * @jest-environment node
 */
// info 浏览器开窗入口的引擎选择集成测试：显式回退可见、禁止静默切换、未支持引擎诚实失败

// info mock electron：webContents.getAllWebContents 由用例注入受控列表
jest.mock('electron', () => ({
  webContents: {
    getAllWebContents: jest.fn(() => []),
  },
}));

// info mock 窗口注册表：按 kind==='browser' 返回受控窗口实例
const mockGetChildWindow = jest.fn<unknown, [string, string]>(() => null);
const mockOpenBrowserWindow = jest.fn(
  (_hostKey: string, _url?: string) => 'created' as const,
);
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaChildWindow: (...args: [string, string]) => mockGetChildWindow(...args),
  openYunaBrowserWindow: (hostKey: string, url?: string) =>
    mockOpenBrowserWindow(hostKey, url),
}));

// info mock 会话配置重放与控制命令派发，隔离真实存储与渲染层通道
jest.mock('../browserConfigCore', () => ({
  replayPersistedBrowserConfigForHost: jest.fn(async () => {}),
}));
jest.mock('../browserControl', () => ({
  dispatchBrowserControl: jest.fn(() => true),
}));

// info mock 引擎适配层：由用例直接注入门禁结果，验证开窗入口的消费逻辑
const mockOpenGate = jest.fn();
jest.mock('../browserEngineEnsureAdapter', () => ({
  openBrowserEnsureEngineGate: (input: unknown) => mockOpenGate(input),
}));

import { webContents } from 'electron';
import { ensureYunaBrowserWindowReady } from '../browserEnsure';
import type { BrowserEngineKind } from '../browserEngineCapabilityCore';

/** 构造引擎门禁结果（decorate 按契约写入引擎与说明） */
function gateOf(overrides: {
  failure?: {
    ok: false;
    opened: false;
    hasWebview: false;
    error: string;
    engine?: BrowserEngineKind;
    engineExplanation?: string;
  };
  engine?: BrowserEngineKind;
  explanation?: string;
}) {
  return {
    ...(overrides.failure ? { failure: overrides.failure } : {}),
    decorate: <T extends object>(result: T) => ({
      ...result,
      ...(overrides.engine ? { engine: overrides.engine } : {}),
      ...(overrides.explanation
        ? { engineExplanation: overrides.explanation }
        : {}),
    }),
  };
}

/** 构造 webContents mock（含宿主关联与 URL） */
const makeWc = (
  id: number,
  type: string,
  url: string,
  hostWcId: number | null,
): unknown => ({
  id,
  isDestroyed: () => false,
  getType: () => type,
  getURL: () => url,
  hostWebContents:
    hostWcId == null ? null : { id: hostWcId, isDestroyed: () => false },
});

/** 构造浏览器子窗口 mock（宿主页面 webContents id = 900） */
const makeBrowserWin = (): unknown => ({
  isDestroyed: () => false,
  webContents: { id: 900 },
});

/** 让已有浏览器窗口处于渲染层就绪状态 */
function stubReadyWindow(): void {
  mockGetChildWindow.mockReturnValue(makeBrowserWin());
  (webContents.getAllWebContents as jest.Mock).mockReturnValue([
    makeWc(1, 'webview', 'https://example.com/', 900),
  ]);
}

describe('ensureYunaBrowserWindowReady 引擎选择', () => {
  beforeEach(() => {
    mockGetChildWindow.mockReset();
    mockOpenBrowserWindow.mockClear();
    mockOpenGate.mockReset();
    (webContents.getAllWebContents as jest.Mock).mockReset();
  });

  it('未指定引擎时不触发探测并保持原有行为', async () => {
    stubReadyWindow();
    const result = await ensureYunaBrowserWindowReady('host-1');

    expect(result).toEqual({ ok: true, opened: false, hasWebview: true });
    expect(mockOpenGate).not.toHaveBeenCalled();
  });

  it('显式请求可用引擎时返回选中引擎与说明', async () => {
    stubReadyWindow();
    mockOpenGate.mockResolvedValue(
      gateOf({
        engine: 'chromium',
        explanation: 'requested engine chromium is available.',
      }),
    );

    const result = await ensureYunaBrowserWindowReady('host-1', {
      engine: 'chromium',
    });

    expect(result).toMatchObject({
      ok: true,
      hasWebview: true,
      engine: 'chromium',
    });
    expect(result.engineExplanation).toContain('chromium');
    expect(mockOpenGate).toHaveBeenCalledWith({
      engine: 'chromium',
      allowFallback: false,
    });
  });

  it('显式传入 WebKit 安装钩子时原样透传给引擎门禁', async () => {
    stubReadyWindow();
    mockOpenGate.mockResolvedValue(
      gateOf({
        engine: 'webkit',
        explanation: 'requested engine webkit is available after installed.',
      }),
    );

    /** WebKit 安装钩子 */
    const webkitInstall = { sourceDir: '/tmp/source', allowInstall: true };
    const result = await ensureYunaBrowserWindowReady('host-1', {
      engine: 'webkit',
      webkitInstall,
    });

    expect(result).toMatchObject({ ok: true, engine: 'webkit' });
    expect(mockOpenGate).toHaveBeenCalledWith({
      engine: 'webkit',
      allowFallback: false,
      webkitInstall,
    });
  });

  it('请求引擎不可用且未开启回退时不打开窗口并返回原因', async () => {
    mockOpenGate.mockResolvedValue(
      gateOf({
        failure: {
          ok: false,
          opened: false,
          hasWebview: false,
          error: 'browser-engine-unavailable: requested-unavailable',
          engineExplanation: 'requested engine webkit is unavailable.',
        },
      }),
    );

    const result = await ensureYunaBrowserWindowReady('host-1', {
      engine: 'webkit',
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('browser-engine-unavailable');
    expect(result.engineExplanation).toContain('webkit');
    expect(mockOpenBrowserWindow).not.toHaveBeenCalled();
  });

  it('请求引擎不可用但允许回退时显式使用回退引擎', async () => {
    stubReadyWindow();
    mockOpenGate.mockResolvedValue(
      gateOf({
        engine: 'chromium',
        explanation:
          'requested engine webkit is unavailable; explicit fallback to chromium.',
      }),
    );

    const result = await ensureYunaBrowserWindowReady('host-1', {
      engine: 'webkit',
      allowEngineFallback: true,
    });

    expect(result).toMatchObject({
      ok: true,
      hasWebview: true,
      engine: 'chromium',
    });
    expect(result.engineExplanation).toContain('fallback');
    expect(mockOpenGate).toHaveBeenCalledWith({
      engine: 'webkit',
      allowFallback: true,
    });
  });

  it('选中的非 Chromium 引擎在开窗入口诚实失败而非静默改用 Chromium', async () => {
    mockOpenGate.mockResolvedValue(
      gateOf({
        failure: {
          ok: false,
          opened: false,
          hasWebview: false,
          error: 'browser-engine-not-supported-by-ensure: edge',
          engine: 'edge',
          engineExplanation: 'requested engine edge is available.',
        },
      }),
    );

    const result = await ensureYunaBrowserWindowReady('host-1', {
      engine: 'edge',
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('browser-engine-not-supported-by-ensure');
    expect(result.engine).toBe('edge');
    expect(mockOpenBrowserWindow).not.toHaveBeenCalled();
  });
});
