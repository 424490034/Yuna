// info edgePlaywrightService 单测：会话生命周期/复用、30 分钟不活动清理、deferred 续等、
// info 传输层校验、vm 沙箱加固（f2）。mock playwright-core 与组服务，验证关键路径与异常分支。

import { chromium } from 'playwright-core';
import { EdgePlaywrightService } from './edgePlaywrightService';
import { getEdgeViewRegistry } from './edgeViewRegistry';
import {
  EdgeViewGroupServiceLike,
  EdgeCdpRequest,
  EdgeMessageListener,
  EdgeGenericListener,
  EdgeScreenshotScaleProvider,
} from './types';

jest.mock('playwright-core', () => ({
  chromium: {
    connectOverCDP: jest.fn(),
  },
}));

jest.mock('./edgeViewRegistry', () => ({
  getEdgeViewRegistry: jest.fn(),
  resetEdgeViewRegistry: jest.fn(),
}));

const connectOverCDP = chromium.connectOverCDP as unknown as jest.Mock;

// ---------------------------------------------------------------------------
// info 伪 Playwright 对象图：browser → context → page
// ---------------------------------------------------------------------------

class FakeBrowser {
  // info 实例字段与 contexts() 方法不得同名（TS 字段会遮蔽原型方法）
  readonly contextList: FakeContext[] = [];
  private readonly disconnectedListeners = new Set<() => void>();

  close = jest.fn(async () => undefined);

  contexts(): FakeContext[] {
    return this.contextList;
  }

  on(event: string, listener: () => void): void {
    if (event === 'disconnected') {
      this.disconnectedListeners.add(listener);
    }
  }

  addContext(context: FakeContext): void {
    this.contextList.push(context);
  }
}

class FakeContext {
  // info 实例字段与 pages() 方法不得同名（TS 字段会遮蔽原型方法）
  readonly pageList: FakePage[] = [];
  private readonly pageListeners = new Set<(page: FakePage) => void>();

  pages(): FakePage[] {
    return this.pageList;
  }

  on(event: string, listener: (page: FakePage) => void): void {
    if (event === 'page') {
      this.pageListeners.add(listener);
    }
  }

  // info 立即返回 viewId，避免轮询定时器（配合 fake timers 使用）
  async newCDPSession(page: FakePage): Promise<{ send: jest.Mock; detach: jest.Mock }> {
    return {
      send: jest.fn(async (method: string) => {
        if (method === 'Target.getTargetInfo') {
          return { targetInfo: { edgeViewId: page.viewId } };
        }
        return {};
      }),
      detach: jest.fn(async () => undefined),
    };
  }

  addPage(page: FakePage): void {
    this.pageList.push(page);
    for (const listener of this.pageListeners) {
      listener(page);
    }
  }

  // info 返回所属 browser（深度代理用例：page.context().browser() 链）
  browser(): FakeBrowser {
    return this.owner;
  }

  // info newPage 桩：真实 Playwright context 具备该破坏性方法，沙箱须拦截
  newPage = jest.fn(async () => undefined);

  owner!: FakeBrowser;
}

class FakePage {
  closed = false;
  // info 可由测试注入的可等待方法（deferred 续等用例）
  waitForSomething?: jest.Mock<Promise<unknown>>;

  constructor(
    readonly viewId: string,
    private readonly urlValue = 'https://example.com/',
    private readonly titleValue = 'Example Page',
  ) {}

  on(): void {
    /* 感知层订阅事件：测试中不触发 */
  }

  once(): void {
    /* 感知层订阅事件：测试中不触发 */
  }

  setDefaultTimeout(): void {
    /* 无操作 */
  }

  isClosed(): boolean {
    return this.closed;
  }

  url(): string {
    return this.urlValue;
  }

  title(): Promise<string> {
    return Promise.resolve(this.titleValue);
  }

  async ariaSnapshot(): Promise<string> {
    return '<aria-snapshot>';
  }

  // info 交互元素轻量快照桩：真实 Playwright Page 必有 locator().ariaSnapshot()
  locator(): { ariaSnapshot: () => Promise<string> } {
    return { ariaSnapshot: () => Promise.resolve('') };
  }

  mainFrame(): unknown {
    return this;
  }

  async waitForLoadState(): Promise<void> {
    /* 立即稳定 */
  }

  async waitForURL(): Promise<void> {
    /* 立即稳定 */
  }

  context(): FakeContext {
    return this.ctx;
  }

  ctx!: FakeContext;
}
// ---------------------------------------------------------------------------
// info 伪组服务
// ---------------------------------------------------------------------------

function createFakeGroupService(): EdgeViewGroupServiceLike & {
  createGroup: jest.Mock;
  destroyGroup: jest.Mock;
  sendCDPMessage: jest.Mock;
} {
  return {
    createGroup: jest.fn(async () => 'group-1'),
    destroyGroup: jest.fn(async () => undefined),
    sendCDPMessage: jest.fn(async () => undefined),
    onDynamicCDPMessage: jest.fn((_groupId: string, _listener: EdgeMessageListener) => undefined),
    onDynamicDidDestroy: jest.fn((_groupId: string, _listener: EdgeGenericListener) => undefined),
  };
}

// info 组装一个含单页会话的对象图：browser 含一个 context，context 已含目标 page
function setupPlaywrightGraph(viewId: string): {
  browser: FakeBrowser;
  context: FakeContext;
  page: FakePage;
} {
  const browser = new FakeBrowser();
  const context = new FakeContext();
  browser.addContext(context);
  const page = new FakePage(viewId);
  page.ctx = context;
  context.addPage(page);
  return { browser, context, page };
}

// info 创建服务并让 connectOverCDP 返回给定 browser
function createService(groupService = createFakeGroupService()): {
  service: EdgePlaywrightService;
  groupService: typeof groupService;
} {
  return { service: new EdgePlaywrightService({ groupService }), groupService };
}

describe('EdgePlaywrightService（会话生命周期）', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  test('惰性创建会话且同会话复用连接', async () => {
    const { service } = createService();
    const { browser } = setupPlaywrightGraph('tab-1');
    connectOverCDP.mockReturnValue(Promise.resolve(browser));

    const summary = await service.getSummary('conv-1', 'tab-1');
    expect(summary.url).toBe('https://example.com/');
    expect(summary.title).toBe('Example Page');

    // info 再次调用不重建连接
    await service.getSummary('conv-1', 'tab-1');
    expect(connectOverCDP).toHaveBeenCalledTimes(1);

    // info 创建组时按会话过滤 audience
    const groupService = createFakeGroupService();
    await createService(groupService).service.getSummary('conv-2', 'tab-1');
    expect(groupService.createGroup).toHaveBeenCalledWith({
      audience: { type: 'agent', sessionId: 'conv-2' },
    });
  });

  test('disposeSession 后重建连接', async () => {
    const { service, groupService } = createService();
    const { browser } = setupPlaywrightGraph('tab-1');
    connectOverCDP.mockReturnValue(Promise.resolve(browser));

    await service.getSummary('conv-1', 'tab-1');
    expect(connectOverCDP).toHaveBeenCalledTimes(1);

    await service.disposeSession('conv-1');
    expect(browser.close).toHaveBeenCalled();
    expect(groupService.destroyGroup).toHaveBeenCalledWith('group-1');

    await service.getSummary('conv-1', 'tab-1');
    expect(connectOverCDP).toHaveBeenCalledTimes(2);
  });

  test('disposeAllSessions 批量回收所有会话且服务仍可用（对齐 VS Code onDidDisposeSession）', async () => {
    const { service, groupService } = createService();
    const graph1 = setupPlaywrightGraph('tab-1');
    const browser2 = new FakeBrowser();
    const context2 = new FakeContext();
    const page2 = new FakePage('tab-1');
    page2.ctx = context2;
    browser2.addContext(context2);
    context2.addPage(page2);
    connectOverCDP
      .mockReturnValueOnce(Promise.resolve(graph1.browser))
      .mockReturnValueOnce(Promise.resolve(browser2));

    await service.getSummary('conv-1', 'tab-1');
    await service.getSummary('conv-2', 'tab-1');
    expect(connectOverCDP).toHaveBeenCalledTimes(2);

    // info 一次性回收全部会话：browser 关闭 + 组销毁 + 计时清理
    service.disposeAllSessions();
    expect(graph1.browser.close).toHaveBeenCalled();
    expect(browser2.close).toHaveBeenCalled();
    expect(groupService.destroyGroup).toHaveBeenCalledWith('group-1');
    expect(groupService.destroyGroup.mock.calls.length).toBeGreaterThanOrEqual(2);

    // info 服务未 disposed，回收后可继续创建新会话
    const graph3 = setupPlaywrightGraph('tab-1');
    connectOverCDP.mockReturnValue(Promise.resolve(graph3.browser));
    await service.getSummary('conv-3', 'tab-1');
    expect(connectOverCDP).toHaveBeenCalledTimes(3);
  });

  test('30 分钟不活动后自动清理会话', async () => {
    jest.useFakeTimers();
    const { service, groupService } = createService();
    const { browser } = setupPlaywrightGraph('tab-1');
    connectOverCDP.mockReturnValue(Promise.resolve(browser));

    await service.getSummary('conv-1', 'tab-1');
    expect(connectOverCDP).toHaveBeenCalledTimes(1);

    // info 推进 30 分钟 + 缓冲，触发不活动清理
    await jest.advanceTimersByTimeAsync(30 * 60_000 + 100);
    expect(browser.close).toHaveBeenCalled();
    expect(groupService.destroyGroup).toHaveBeenCalledWith('group-1');
  });

  test('传输层拒绝非法 CDP 载荷', async () => {
    const { service, groupService } = createService();
    const { browser } = setupPlaywrightGraph('tab-1');
    connectOverCDP.mockReturnValue(Promise.resolve(browser));

    await service.getSummary('conv-1', 'tab-1');
    const transport = connectOverCDP.mock.calls[0][0] as { send: (raw: object) => void };

    // info 非法载荷（id 非数字）直接抛错
    expect(() => transport.send({ id: 'bad', method: 'Foo.bar' })).toThrow(
      /Unexpected CDP transport payload/,
    );

    // info 合法载荷转发到组服务
    const message: EdgeCdpRequest = { id: 5, method: 'Page.reload', params: {} };
    transport.send(message);
    expect(groupService.sendCDPMessage).toHaveBeenCalledWith('group-1', message);
  });
});

describe('EdgePlaywrightService（deferred 续等）', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  test('超时挂起为 deferred，续等返回最终结果', async () => {
    const { service } = createService();

    // info 重建对象图：page 提供由测试控制的可等待方法 waitForSomething
    const browser = new FakeBrowser();
    const context = new FakeContext();
    browser.addContext(context);
    const page = new FakePage('tab-1');
    page.ctx = context;
    context.addPage(page);
    let resolveWait: ((value: string) => void) | undefined;
    const controllable = new Promise<string>((resolve) => {
      resolveWait = resolve;
    });
    page.waitForSomething = jest.fn(() => controllable);
    connectOverCDP.mockReturnValue(Promise.resolve(browser));

    const fnDef = 'async (page) => { await page.waitForSomething(); return "done"; }';

    // info 触发超时（推进 100ms 后 invokeFunction 返回挂起结果）
    const invokePromise = service.invokeFunction('conv-1', 'tab-1', fnDef, [], 100);
    await jest.advanceTimersByTimeAsync(150);
    const first = await invokePromise;

    expect(first.deferredResultId).toBeDefined();
    expect(first.error).toMatch(/Timed out after 100ms/);

    // info 底层操作最终完成 → 续等返回结果
    resolveWait?.('done');
    const resumed = await service.waitForDeferredResult('conv-1', first.deferredResultId!, 1000);
    expect(resumed.result).toBe('done');
    expect(resumed.deferredResultId).toBeUndefined();
  });
});

describe('EdgePlaywrightService（vm 沙箱加固）', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  function setupWithPage(): void {
    const browser = new FakeBrowser();
    const context = new FakeContext();
    browser.addContext(context);
    context.owner = browser;
    const page = new FakePage('tab-1');
    page.ctx = context;
    context.addPage(page);
    connectOverCDP.mockReturnValue(Promise.resolve(browser));
  }

  test('入参透传且沙箱方法可调用', async () => {
    const { service } = createService();
    setupWithPage();

    // info fnDef 参数契约：(page, ...args) spread（对齐 VS Code），第二参数起为逐个入参
    const res = await service.invokeFunction(
      'conv-1',
      'tab-1',
      '(page, arg) => { return { arg, url: page.url() }; }',
      ['hello'],
    );
    expect(res.error).toBeUndefined();
    expect(res.result).toEqual({ arg: 'hello', url: 'https://example.com/' });
  });

  test('args 按 spread 契约逐参注入（与工具层 fnDef 写法一致）', async () => {
    const { service } = createService();
    setupWithPage();

    // info 工具层 fnDef 形如 (page, selector, text, submit, key)，args 数组逐参展开
    const res = await service.invokeFunction(
      'conv-1',
      'tab-1',
      '(page, a, b, c) => { return [a, b, c]; }',
      ['x', 'y', 'z'],
    );
    expect(res.error).toBeUndefined();
    expect(res.result).toEqual(['x', 'y', 'z']);
  });

  test('沙箱阻断 page.constructor 元属性访问（f2 修复）', async () => {
    const { service } = createService();
    setupWithPage();

    const res = await service.invokeFunction('conv-1', 'tab-1', '(page) => page.constructor', []);
    expect(res.error).toContain('沙箱内禁止访问 constructor');
  });

  test('沙箱 page 对象只读（禁止写入）', async () => {
    const { service } = createService();
    setupWithPage();

    const res = await service.invokeFunction('conv-1', 'tab-1', '(page) => { page.foo = 1; return 1; }', []);
    expect(res.error).toContain('沙箱内 page 对象只读');
  });

  test('沙箱阻断 page.context().browser().close() 等破坏性浏览器级调用（深度代理）', async () => {
    const { service } = createService();
    setupWithPage();

    const res = await service.invokeFunction(
      'conv-1',
      'tab-1',
      '(page) => page.context().browser().close()',
      [],
    );
    expect(res.error).toContain('沙箱内禁止调用 close');
  });

  test('沙箱阻断 context.newPage 创建不受控目标', async () => {
    const { service } = createService();
    setupWithPage();

    const res = await service.invokeFunction(
      'conv-1',
      'tab-1',
      '(page) => page.context().newPage()',
      [],
    );
    expect(res.error).toContain('沙箱内禁止调用 newPage');
  });

  test('深度代理下方法链仍可用（page.locator().ariaSnapshot() 返回值可达）', async () => {
    const { service } = createService();
    setupWithPage();

    // info locator().ariaSnapshot() 是真实 Playwright 方法链（depth 2），应可正常调用
    const res = await service.invokeFunction(
      'conv-1',
      'tab-1',
      'async (page) => { const s = await page.locator("input").ariaSnapshot(); return String(s).slice(0, 20); }',
      [],
    );
    expect(res.error).toBeUndefined();
    expect(res.result).toBeDefined();
  });

  test('深度代理下 page 顶层属性透传（page.url() 返回原始值）', async () => {
    const { service } = createService();
    setupWithPage();

    const res = await service.invokeFunction(
      'conv-1',
      'tab-1',
      'async (page) => ({ url: await page.url(), title: await page.title() })',
      [],
    );
    expect(res.error).toBeUndefined();
    expect(res.result).toEqual({ url: 'https://example.com/', title: 'Example Page' });
  });
});

describe('EdgePlaywrightService（截图重试）', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  // info 让注册表返回给定的伪 webContents（getZoomFactor + capturePage）
  function stubRegistryWithWebContents(webContents: unknown): void {
    (getEdgeViewRegistry as unknown as jest.Mock).mockReturnValue({
      getWebContents: jest.fn(() => webContents),
    });
  }

  test('UnknownVizError 瞬时错误重试后成功返回 viewport 截图', async () => {
    jest.useFakeTimers();
    const { service } = createService();
    const { browser } = setupPlaywrightGraph('tab-1');
    connectOverCDP.mockReturnValue(Promise.resolve(browser));

    let attempts = 0;
    const capturePage = jest.fn(async () => {
      attempts += 1;
      // info 前两次为渲染管线未就绪的瞬时错误，第三次恢复
      if (attempts < 3) {
        throw new Error('UnknownVizError');
      }
      return { toJPEG: () => ({ toString: () => 'aGVsbG8=' }) };
    });
    stubRegistryWithWebContents({ getZoomFactor: () => 1, capturePage });

    const promise = service.captureScreenshot('conv-1', 'tab-1');
    await jest.advanceTimersByTimeAsync(16 * 5);
    const result = await promise;

    expect(result.mode).toBe('viewport');
    expect(result.base64).toBe('aGVsbG8=');
    expect(capturePage).toHaveBeenCalledTimes(3);
    expect(capturePage).toHaveBeenCalledWith(undefined, { stayHidden: true });
  });

  test('持续 UnknownVizError 时重试 5 次后放弃并抛错', async () => {
    jest.useFakeTimers();
    const { service } = createService();
    const { browser } = setupPlaywrightGraph('tab-1');
    connectOverCDP.mockReturnValue(Promise.resolve(browser));

    const capturePage = jest.fn(async () => {
      throw new Error('UnknownVizError');
    });
    stubRegistryWithWebContents({ getZoomFactor: () => 1, capturePage });

    const promise = service.captureScreenshot('conv-1', 'tab-1');
    // info 先挂接拒绝断言，避免定时器推进期间触发未处理拒绝
    const assertion = expect(promise).rejects.toThrow(/Failed to capture screenshot after 5 attempts/);
    await jest.advanceTimersByTimeAsync(16 * 5);

    await assertion;
    expect(capturePage).toHaveBeenCalledTimes(5);
  });

  test('非 UnknownVizError 错误立即抛出不重试', async () => {
    const { service } = createService();
    const { browser } = setupPlaywrightGraph('tab-1');
    connectOverCDP.mockReturnValue(Promise.resolve(browser));

    const capturePage = jest.fn(async () => {
      throw new Error('generic failure');
    });
    stubRegistryWithWebContents({ getZoomFactor: () => 1, capturePage });

    await expect(service.captureScreenshot('conv-1', 'tab-1')).rejects.toThrow('generic failure');
    expect(capturePage).toHaveBeenCalledTimes(1);
  });

  test('元素截图按 三因子（visualViewportScale×zoom×emulation）换算 screenRect', async () => {
    const { browser } = setupPlaywrightGraph('tab-1');
    connectOverCDP.mockReturnValue(Promise.resolve(browser));

    const capturePage = jest.fn(async () => ({
      toJPEG: () => ({ toString: () => 'aGVsbG8=' }),
    }));
    // info webContents.id=7；provider 按该 id 提供 emulation=2、visualViewport=1.5
    const screenshotScaleProvider: EdgeScreenshotScaleProvider = {
      getEmulationScale: (id) => (id === 7 ? 2 : 1),
      getVisualViewportScale: (id) => Promise.resolve(id === 7 ? 1.5 : 1),
    };
    const svc = new EdgePlaywrightService({
      groupService: createFakeGroupService(),
      screenshotScaleProvider,
    });
    // info 复用已解析的连接：让新服务也走同一 browser 映射
    stubRegistryWithWebContents({
      id: 7,
      getZoomFactor: () => 2,
      capturePage,
    });

    await svc.getSummary('conv-1', 'tab-1');
    const result = await svc.captureScreenshot('conv-1', 'tab-1', {
      x: 10,
      y: 20,
      width: 30,
      height: 40,
    });

    expect(result.mode).toBe('element');
    // info factor = 1.5 × 2 × 2 = 6
    expect(capturePage).toHaveBeenCalledWith(
      { x: 60, y: 120, width: 180, height: 240 },
      { stayHidden: true },
    );
  });
});
