/**
 * @jest-environment node
 */
// info Playwright 工具「按需自启」接入测试：窗口未开时先自动开窗再取页面，
// info 导航动作把目标 URL 作为开窗初始标签页；桥接与自启模块均以 mock 注入

// info mock 窗口自启模块（避免连带加载窗口注册表与 electron-store）
const ensureMock = jest.fn();
jest.mock('../browserEnsure', () => ({
  ensureYunaBrowserWindowReady: (hostKey: string, opts?: unknown) => ensureMock(hostKey, opts),
  normalizeBrowserSeedUrl: (raw: string) => raw,
}));

// info mock CDP 桥接模块（避免加载 electron 与 playwright-core）
const acquireMock = jest.fn();
const statusMock = jest.fn(async () => ({ enabled: true, connected: false, port: null }));
jest.mock('../playwrightBridge', () => ({
  acquirePageForHost: (ref: unknown, opts?: unknown) => acquireMock(ref, opts),
  getPlaywrightStatus: () => statusMock(),
}));

import { executePlaywrightTool } from '../playwrightTool';

/** 工具执行上下文（宿主 key + 工作区根） */
const ctx = { hostKey: 'host-1', workspaceRoot: null };

/** 构造最小 Playwright Page 替身（仅覆盖被测动作用到的成员） */
const makeFakePage = (): Record<string, unknown> => ({
  url: () => 'https://example.com/',
  goto: jest.fn(async () => ({ status: () => 200 })),
  title: jest.fn(async () => 'Example'),
  evaluate: jest.fn(async () => 2),
  context: () => ({}),
});

describe('executePlaywrightTool 按需自启接入', () => {
  beforeEach(() => {
    ensureMock.mockReset();
    acquireMock.mockReset();
    statusMock.mockClear();
  });

  it('缺 action 时直接报错且不触发开窗', async () => {
    const result = await executePlaywrightTool(
      { id: 'c1', name: 'playwright', arguments: {} },
      ctx,
    );
    expect(result.isError).toBe(true);
    expect(result.content).toContain('action is required');
    expect(ensureMock).not.toHaveBeenCalled();
  });

  it('status 动作不触发开窗', async () => {
    const result = await executePlaywrightTool(
      { id: 'c2', name: 'playwright', arguments: { action: 'status' } },
      ctx,
    );
    expect(result.isError).toBe(false);
    expect(ensureMock).not.toHaveBeenCalled();
  });

  it('自动化能力被禁用时不打开窗口并诚实报错', async () => {
    statusMock.mockResolvedValueOnce({ enabled: false, connected: false, port: null });
    const result = await executePlaywrightTool(
      { id: 'c2b', name: 'playwright', arguments: { action: 'snapshot' } },
      ctx,
    );
    expect(result.isError).toBe(true);
    expect(result.content).toContain('YUNA_AI_BROWSER=0');
    expect(ensureMock).not.toHaveBeenCalled();
  });

  it('窗口已开（非空白页）时按需自启不拦路并取页面', async () => {
    ensureMock.mockResolvedValue({ ok: true, opened: false });
    acquireMock.mockRejectedValue(
      new Error('未在宿主 host-1 中找到独立浏览器的 webview。浏览器窗口可能仍在初始化，请稍后重试。'),
    );
    const result = await executePlaywrightTool(
      { id: 'c3', name: 'playwright', arguments: { action: 'snapshot' } },
      ctx,
    );
    expect(ensureMock).toHaveBeenCalledWith('host-1', { initialUrl: undefined });
    expect(acquireMock).toHaveBeenCalledTimes(1);
    expect(acquireMock.mock.calls[0][1]).toEqual({ waitForPageMs: 20_000 });
    expect(result.isError).toBe(true);
    expect(result.content).toContain('浏览器窗口可能仍在初始化');
  });

  it('新建窗口且非导航动作时直接给出导航指引（不空等页面就绪）', async () => {
    ensureMock.mockResolvedValue({ ok: true, opened: true });
    const result = await executePlaywrightTool(
      { id: 'c3b', name: 'playwright', arguments: { action: 'snapshot' } },
      ctx,
    );
    expect(result.isError).toBe(true);
    expect(result.content).toContain('请先执行 navigate 到目标 URL');
    expect(acquireMock).not.toHaveBeenCalled();
  });

  it('自动开窗失败时立即返回错误且不取页面', async () => {
    ensureMock.mockResolvedValue({
      ok: false,
      opened: true,
      error: 'browser-window-not-ready',
    });
    const result = await executePlaywrightTool(
      { id: 'c4', name: 'playwright', arguments: { action: 'snapshot' } },
      ctx,
    );
    expect(result.isError).toBe(true);
    expect(result.content).toContain('browser-window-not-ready');
    expect(acquireMock).not.toHaveBeenCalled();
  });

  it('navigate 把目标 URL 作为开窗初始标签页', async () => {
    ensureMock.mockResolvedValue({ ok: true, opened: true });
    const page = makeFakePage();
    acquireMock.mockResolvedValue({ page, context: {}, webContentsId: 1 });
    const result = await executePlaywrightTool(
      {
        id: 'c5',
        name: 'playwright',
        arguments: { action: 'navigate', url: 'example.com' },
      },
      ctx,
    );
    expect(ensureMock).toHaveBeenCalledWith('host-1', { initialUrl: 'example.com' });
    expect(result.isError).toBe(false);
    expect(result.content).toContain('https://example.com/');
  });

  it('非导航动作不传初始标签页', async () => {
    ensureMock.mockResolvedValue({ ok: true, opened: false });
    const page = makeFakePage();
    acquireMock.mockResolvedValue({ page, context: {}, webContentsId: 1 });
    const result = await executePlaywrightTool(
      {
        id: 'c6',
        name: 'playwright',
        arguments: { action: 'evaluate', expression: '1 + 1' },
      },
      ctx,
    );
    expect(ensureMock).toHaveBeenCalledWith('host-1', { initialUrl: undefined });
    expect(result.isError).toBe(false);
    expect(result.content).toContain('"result": "2"');
  });
});
