// info 外置浏览器能力处理器测试：工具元数据、参数 schema 与宿主动作桥。

/** Relay 连接状态替身（默认未连接，按用例切换） */
const mockRelayState = { connected: false };

jest.mock('../browserRelayHost', () => ({
  ensureYunaBrowserRelay: jest.fn(async () => ({
    running: true,
    connected: mockRelayState.connected,
  })),
  isYunaBrowserRelayConnected: jest.fn(async () => mockRelayState.connected),
}));

import {
  BROWSER_CAPABILITY_PARAMETERS,
  createBrowserCapabilityTool,
  type BrowserPreludeFactory,
} from '../browserCapabilityTool';
import type { CapabilityToolSession } from '../capabilityToolTypes';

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

describe('browserCapabilityTool', () => {
  beforeEach(() => {
    mockRelayState.connected = false;
  });

  it('工具名与描述可被模型读取', () => {
    const tool = createBrowserCapabilityTool(makeSession(), () => ({
      name: 'browser',
      invoke: async () => ({ content: [] }),
    }));
    expect(tool.name).toBe('browser');
    expect(tool.description.length).toBeGreaterThan(20);
  });

  it('参数 schema 声明动作枚举', () => {
    const actions = (
      BROWSER_CAPABILITY_PARAMETERS.properties as Record<string, { enum?: string[] }>
    ).action;
    expect(actions.enum).toEqual(['open', 'close', 'run', 'call', 'tabs', 'targets', 'console', 'errors']);
  });

  it('targets 动作在 relay 不可用时回退专用 profile', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await tool.invoke({ action: 'targets' });
    // info relay 不可用时 auto 回退专用 profile
    expect(calls[0]).toEqual({ action: 'targets', app: { relay: false } });
  });

  it('参数 schema 必填动作', () => {
    expect(BROWSER_CAPABILITY_PARAMETERS.required).toEqual(['action']);
  });

  it('console 动作翻译为上游 call 链并携带捕获选项', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await tool.invoke({
      action: 'console',
      name: 'docs',
      level: 'warn',
      since: 12,
      limit: 5,
      clear: false,
      timeout: 9,
    });
    expect(calls[0]).toEqual({
      name: 'docs',
      timeout: 9,
      action: 'call',
      chain: [
        {
          method: 'console',
          args: [{ level: 'warn', since: 12, limit: 5, clear: false }],
        },
      ],
    });
  });

  it('errors 动作无捕获选项时以空参数调用上游方法', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await tool.invoke({ action: 'errors' });
    expect(calls[0]).toEqual({
      action: 'call',
      chain: [{ method: 'errors', args: [] }],
    });
  });

  it('open 动作在 relay 不可用时回退专用 profile', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await tool.invoke({ action: 'open', url: 'https://example.com' });
    // info relay 不可用时 auto 回退专用 profile
    expect(calls[0]).toEqual({
      action: 'open',
      url: 'https://example.com',
      app: { relay: false },
    });
  });

  it('dedicated 模式强制跳过 relay，保留显式 app 参数', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(
      {
        ...makeSession(),
        getExternalBrowserMode: () => 'dedicated',
      },
      factory,
    );
    await tool.invoke({ action: 'open', url: 'https://example.com' });
    await tool.invoke({
      action: 'open',
      url: 'https://example.com',
      app: { args: ['--lang=zh-CN'] },
    });
    expect(calls[0]).toEqual({
      action: 'open',
      url: 'https://example.com',
      app: { relay: false },
    });
    expect(calls[1]).toEqual({
      action: 'open',
      url: 'https://example.com',
      app: { args: ['--lang=zh-CN'], relay: false },
    });
  });

  it('auto + relay 已连接时强制走常用浏览器，忽略 path/cdp_url', async () => {
    mockRelayState.connected = true;
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await tool.invoke({
      action: 'open',
      url: 'https://example.com',
      app: { path: 'C:\\chrome.exe', cdp_url: 'http://127.0.0.1:9222' },
    });
    expect(calls[0]).toEqual({
      action: 'open',
      url: 'https://example.com',
      app: {
        relay: true,
      },
    });
  });

  it('宿主动作结果经转译后产出内容块', async () => {
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async () => ({
        content: [{ type: 'text', text: 'opened' }],
        details: { url: 'https://example.com' },
      }),
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    const result = await tool.invoke({ action: 'open', url: 'https://example.com' });
    expect(result.content[0]).toEqual({ type: 'text', text: 'opened' });
    expect(result.details).toEqual({ url: 'https://example.com' });
  });

  it('调用时透传会话与中止信号', async () => {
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
    await tool.invoke({ action: 'tabs' }, controller.signal);
    expect(received).toEqual({ toolCallId: 'browser', aborted: false });
  });

  it('释放资源：回收本会话打开的标签', async () => {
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
    // info 只回收本会话打开的标签（不用 all，避免影响其他会话）
    expect(closed).toContainEqual({ action: 'close', name: 'docs' });
    expect(closed).toContainEqual({ action: 'close', name: 'main' });
    expect(closed).not.toContainEqual({ action: 'close', all: true });
  });

  it('释放资源：未调用过能力时不触发上游加载', async () => {
    let created = 0;
    const factory: BrowserPreludeFactory = () => {
      created += 1;
      return { name: 'browser', invoke: async () => ({ content: [] }) };
    };
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await tool.close?.();
    expect(created).toBe(0);
  });
});
