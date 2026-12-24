// info 统一浏览器能力处理器测试：路由优先级、错误分类、schema 与资源回收。

// info relay 探活替身：外置可用性由 connected 与 endpointUrl 决定
const mockRelayState = {
  connected: true,
  endpointUrl: 'http://127.0.0.1:42521',
};

// info relay target 探测替身：默认有 page target（外置可用）；用例可置 noPageTarget 模拟 tab-only 场景
const mockTargetState = { hasPageTarget: true, drivable: true };

jest.mock('../browserRelayTargetProbe', () => ({
  probeRelayTargets: jest.fn(async () => ({
    drivable: mockTargetState.drivable,
    hasPageTarget: mockTargetState.hasPageTarget,
    count: mockTargetState.drivable ? 1 : 0,
    ...(mockTargetState.drivable ? {} : { reason: 'no-target' }),
    targets: [],
  })),
}));
jest.mock('../browserRelayHost', () => ({
  ensureYunaBrowserRelay: jest.fn(async () => ({
    running: true,
    connected: mockRelayState.connected,
  })),
  probeYunaBrowserRelay: jest.fn(async () => ({
    reachable: true,
    running: true,
    connected: mockRelayState.connected,
    endpointUrl: mockRelayState.endpointUrl,
  })),
}));

import {
  BROWSER_CAPABILITY_PARAMETERS,
  createBrowserCapabilityTool,
  type BrowserCapabilityToolOptions,
  type BrowserPreludeFactory,
} from '../browserCapabilityTool';
import type { CapabilityHostBridge, CapabilityToolSession } from '../capabilityToolTypes';
import type { BrowserInvocationPreferences } from '../../../../../../../shared/ide/capabilitySettings';

/** 构造最小能力会话（单测用） */
function makeSession(): CapabilityToolSession {
  return {
    cwd: process.cwd(),
    hasUI: false,
    settings: {},
    getSessionFile: () => null,
    getSessionSpawns: () => null,
    getSessionId: () => 'session-test',
  };
}

/** 构造浏览器偏好（单测用） */
function makePreferences(): BrowserInvocationPreferences {
  return { relayBrowser: 'chrome', useDedicatedProfile: true };
}

/** 构造外置成功工厂 */
function makeExternalOkFactory(calls: unknown[]): BrowserPreludeFactory {
  return () => ({
    name: 'browser',
    invoke: async (params) => {
      calls.push(params);
      return { content: [] };
    },
  });
}

/** 构造记录主机目标与请求的桥（单测用） */
function makeBridge(handlers: {
  builtin?: (request: unknown) => Promise<unknown>;
  cua?: (request: unknown) => Promise<unknown>;
  restore?: (request: unknown) => Promise<unknown>;
}): { bridge: CapabilityHostBridge; requests: Array<{ target: string; request: unknown }> } {
  const requests: Array<{ target: string; request: unknown }> = [];
  return {
    requests,
    bridge: {
      requestHost: async (target, request) => {
        requests.push({ target, request });
        if (target === 'builtin') return handlers.builtin ? handlers.builtin(request) : null;
        if (target === 'restore') return handlers.restore ? handlers.restore(request) : null;
        return handlers.cua ? handlers.cua(request) : null;
      },
    },
  };
}

describe('browserCapabilityTool', () => {
  beforeEach(() => {
    mockRelayState.connected = true;
    mockRelayState.endpointUrl = 'http://127.0.0.1:42521';
    mockTargetState.drivable = true;
    mockTargetState.hasPageTarget = true;
  });

  it('工具名与描述可被模型读取', () => {
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory([]));
    expect(tool.name).toBe('browser');
    expect(tool.description.length).toBeGreaterThan(20);
  });

  it('外置成功时不构造内置与 CUA', async () => {
    const calls: unknown[] = [];
    const { bridge, requests } = makeBridge({});
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory(calls));
    const result = await tool.invoke(
      { action: 'open', url: 'https://example.com' },
      undefined,
      makePreferences(),
      bridge,
    );
    expect(result.outcome).toBe('success');
    expect(result.details).toMatchObject({ source: 'external' });
    expect(requests).toEqual([]);
  });

  it('外置不可用时经主机桥依次尝试内置和 CUA', async () => {
    mockRelayState.connected = false;
    const { bridge, requests } = makeBridge({
      builtin: async () => ({ content: [], isError: true, outcome: 'unavailable' }),
      cua: async () => ({ content: [{ type: 'text', text: 'CUA opened' }] }),
    });
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory([]));
    const result = await tool.invoke(
      { action: 'snapshot' },
      undefined,
      makePreferences(),
      bridge,
    );
    expect(requests.map((item) => item.target)).toEqual(['restore', 'builtin', 'cua']);
    expect(result.outcome).toBe('success');
    expect(result.details).toMatchObject({ source: 'cua' });
  });

  it('外置业务错误立即原样返回', async () => {
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async () => ({
        content: [{ type: 'text', text: '页面拒绝访问' }],
        isError: true,
      }),
    });
    const { bridge, requests } = makeBridge({});
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    const result = await tool.invoke(
      { action: 'open', url: 'https://example.com' },
      undefined,
      undefined,
      bridge,
    );
    expect(result.isError).toBe(true);
    expect(result.outcome).toBe('business-error');
    expect(result.details).toEqual({ source: 'external' });
    expect(result.content[0]).toEqual({ type: 'text', text: '页面拒绝访问' });
    expect(requests).toEqual([]);
  });

  it('外置上游抛错时保留异常向上传播，而不是吞成空业务错误', async () => {
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async () => {
        throw new Error('Browser code execution hung past grace; tab killed');
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await expect(
      tool.invoke({ action: 'run', code: 'while (true) {}', timeout: 1 }),
    ).rejects.toThrow(/hung past grace/);
  });

  it('内置业务错误立即返回且不尝试 CUA', async () => {
    mockRelayState.connected = false;
    const { bridge, requests } = makeBridge({
      builtin: async () => ({ content: [{ type: 'text', text: '页面拒绝访问' }], isError: true }),
      cua: async () => ({ content: [{ type: 'text', text: 'CUA opened' }] }),
    });
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory([]));
    const result = await tool.invoke(
      { action: 'act' },
      undefined,
      undefined,
      bridge,
    );
    expect(result.isError).toBe(true);
    expect(result.outcome).toBe('business-error');
    expect(result.content[0]).toEqual({ type: 'text', text: '页面拒绝访问' });
    expect(requests.map((item) => item.target)).toEqual(['restore', 'builtin']);
  });

  it('全部来源不可用时返回能力错误', async () => {
    mockRelayState.connected = false;
    const { bridge } = makeBridge({
      builtin: async () => ({ content: [], isError: true, outcome: 'unavailable' }),
      cua: async () => ({ content: [], isError: true, outcome: 'unavailable' }),
    });
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory([]));
    const result = await tool.invoke(
      { action: 'status' },
      undefined,
      undefined,
      bridge,
    );
    expect(result.isError).toBe(true);
    expect(result.outcome).toBe('unavailable');
    expect(result.details).toMatchObject({
      source: 'route',
      reasons: { external: '外部浏览器不可用', builtin: '内置浏览器不可用', cua: 'CUA 不可用' },
    });
  });

  it('恢复钩子命中连接后外置继续执行', async () => {
    mockRelayState.connected = false;
    const { bridge, requests } = makeBridge({
      restore: async () => {
        mockRelayState.connected = true;
        return null;
      },
    });
    const calls: unknown[] = [];
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory(calls));
    const result = await tool.invoke(
      { action: 'open', url: 'https://example.test' },
      undefined,
      makePreferences(),
      bridge,
    );
    expect(result.outcome).toBe('success');
    expect(calls.length).toBe(1);
    expect(requests.map((item) => item.target)).toEqual(['restore']);
  });

  it('恢复钩子未命中连接时降级内置', async () => {
    mockRelayState.connected = false;
    const { bridge, requests } = makeBridge({});
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory([]));
    const result = await tool.invoke(
      { action: 'status' },
      undefined,
      undefined,
      bridge,
    );
    expect(requests.map((item) => item.target)).toEqual(['restore', 'builtin']);
    expect(result.outcome).toBe('success');
  });

  it('强制内置时跳过外置和 CUA', async () => {
    const calls: unknown[] = [];
    const options: BrowserCapabilityToolOptions = { forceBuiltinBrowser: true };
    const { bridge, requests } = makeBridge({});
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory(calls), options);
    const result = await tool.invoke(
      { action: 'status' },
      undefined,
      undefined,
      bridge,
    );
    expect(result.outcome).toBe('success');
    expect(result.details).toMatchObject({ source: 'builtin' });
    expect(requests.map((item) => item.target)).toEqual(['builtin']);
    expect(calls).toEqual([]);
  });

  it('参数 schema 声明统一动作枚举', () => {
    const actions = BROWSER_CAPABILITY_PARAMETERS.properties as Record<string, { enum?: string[] }>;
    expect(actions.action.enum).toEqual([
      'open',
      'close',
      'run',
      'call',
      'tabs',
      'targets',
      'console',
      'errors',
    ]);
    expect(BROWSER_CAPABILITY_PARAMETERS.required).toEqual(['action']);
    expect(BROWSER_CAPABILITY_PARAMETERS.additionalProperties).toBe(false);
  });

  it('完整协议动作直接交给外置浏览器，不因 relay 不可用被拦截', async () => {
    mockRelayState.connected = false;
    const calls: unknown[] = [];
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory(calls));
    const result = await tool.invoke({ action: 'tabs' });
    expect(result.outcome).toBe('success');
    expect(calls).toEqual([{ action: 'tabs' }]);
  });

  it('open 显式指定 app 时即使 relay 不可用也交给外置浏览器（如 CDP 端点）', async () => {
    mockRelayState.connected = false;
    const calls: unknown[] = [];
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory(calls));
    const result = await tool.invoke({
      action: 'open',
      url: 'https://example.com',
      app: 'http://127.0.0.1:9222',
    });
    expect(result.outcome).toBe('success');
    expect(calls[0]).toMatchObject({
      action: 'open',
      url: 'https://example.com',
      app: 'http://127.0.0.1:9222',
    });
  });

  it('open 未指定 app 且 relay 不可用时由外置上游自动选择浏览器而非直接降级内置', async () => {
    mockRelayState.connected = false;
    const calls: unknown[] = [];
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory(calls));
    const result = await tool.invoke({ action: 'open', url: 'https://example.com' });
    expect(result.outcome).toBe('success');
    expect(result.details).toMatchObject({ source: 'external' });
    expect(calls[0]).toMatchObject({ action: 'open', app: 'auto' });
  });

  it('完整协议的 console/errors 捕获参数翻译为上游 call 链', async () => {
    const calls: unknown[] = [];
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory(calls));
    const result = await tool.invoke({
      action: 'console',
      level: 'warn',
      since: 3,
      limit: 5,
      clear: true,
    });
    expect(result.outcome).toBe('success');
    expect(calls[0]).toEqual({
      action: 'call',
      chain: [{ method: 'console', args: [{ level: 'warn', since: 3, limit: 5, clear: true }] }],
    });
  });

  it('简化动作在外置可用时仍交给内置浏览器执行', async () => {
    const calls: unknown[] = [];
    const { bridge, requests } = makeBridge({
      builtin: async () => ({ content: [{ type: 'text', text: 'snapshot-ok' }] }),
    });
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory(calls));
    const result = await tool.invoke({ action: 'snapshot' }, undefined, undefined, bridge);
    expect(calls).toEqual([]);
    expect(result.outcome).toBe('success');
    expect(result.details).toMatchObject({ source: 'builtin' });
    expect(requests.map((item) => item.target)).toEqual(['builtin']);
  });

  it('内置/CUA 不支持完整协议动作时明确返回能力不可用且不调用主机桥', async () => {
    const { bridge, requests } = makeBridge({});
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory([]), {
      forceBuiltinBrowser: true,
    });
    const result = await tool.invoke(
      { action: 'run', code: '1 + 1' },
      undefined,
      undefined,
      bridge,
    );
    expect(result.outcome).toBe('unavailable');
    expect(result.content[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('内置浏览器不支持动作 run'),
    });
    expect(requests).toEqual([]);
  });

  it('relay 连接下 open insecure 明确拒绝而非被忽略', async () => {
    const calls: unknown[] = [];
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory(calls));
    const result = await tool.invoke({
      action: 'open',
      url: 'https://example.com',
      insecure: true,
    });
    expect(result.outcome).toBe('business-error');
    expect(result.content[0]).toMatchObject({
      type: 'text',
      text: expect.stringContaining('insecure is not supported through the relay'),
    });
    expect(calls).toEqual([]);
  });

  it('宿主动作结果经转译后产出内容块与结构化明细', async () => {
    const { bridge } = makeBridge({
      builtin: async () => ({
        content: [{ type: 'text', text: 'opened' }],
        details: { url: 'https://example.com' },
      }),
    });
    const options: BrowserCapabilityToolOptions = { forceBuiltinBrowser: true };
    const tool = createBrowserCapabilityTool(makeSession(), makeExternalOkFactory([]), options);
    const result = await tool.invoke(
      { action: 'open', url: 'https://example.com' },
      undefined,
      undefined,
      bridge,
    );
    expect(result.content[0]).toEqual({ type: 'text', text: 'opened' });
    expect(result.details).toMatchObject({ source: 'builtin', url: 'https://example.com' });
  });

  it('调用时透传会话与中止信号到外置上游', async () => {
    const controller = new AbortController();
    let received: { toolCallId: string; aborted: boolean } | null = null;
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (_params, context) => {
        received = {
          toolCallId: context.toolCallId,
          aborted: context.signal?.aborted ?? false,
        };
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await tool.invoke({ action: 'open', url: 'https://example.com' }, controller.signal);
    expect(received).toEqual({ toolCallId: 'browser', aborted: false });
  });

  it('释放资源：回收本会话打开的外置标签', async () => {
    const closed: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        closed.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await tool.invoke({ action: 'open', name: 'docs', url: 'https://example.com' });
    await tool.invoke({ action: 'open', url: 'https://example.org' });
    await tool.close?.();
    expect(closed).toContainEqual({ action: 'close', name: 'docs' });
    expect(closed).toContainEqual({ action: 'close', name: 'main' });
    expect(closed).not.toContainEqual({ action: 'close', all: true });
  });

  it('释放资源：未调用外置能力时不触发上游加载', async () => {
    let created = 0;
    const factory: BrowserPreludeFactory = () => {
      created += 1;
      return { name: 'browser', invoke: async () => ({ content: [] }) };
    };
    const options: BrowserCapabilityToolOptions = { forceBuiltinBrowser: true };
    const tool = createBrowserCapabilityTool(makeSession(), factory, options);
    await tool.close?.();
    expect(created).toBe(0);
  });
});
