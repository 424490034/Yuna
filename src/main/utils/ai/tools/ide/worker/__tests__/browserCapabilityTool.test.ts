// info 外置浏览器能力处理器测试：工具元数据、参数 schema 与宿主动作桥。

/** Relay 探活替身（默认未连接，按用例切换；endpointUrl 模拟动态端口命中） */
const mockRelayState = {
  connected: false,
  endpointUrl: 'http://127.0.0.1:42521',
};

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
    mockRelayState.endpointUrl = 'http://127.0.0.1:42521';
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

  it('targets 动作在 relay 不可用时以 auto 回退专用 profile', async () => {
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
    // info relay 不可用时注入引擎内建的 auto（不含 relay）
    expect(calls[0]).toEqual({ action: 'targets', app: 'auto' });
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

  it('缺省链参数在 worker 侧补空数组后再下发', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    await tool.invoke({ action: 'call', chain: [{ method: 'text' }] });
    expect(calls[0]).toEqual({
      action: 'call',
      chain: [{ method: 'text', args: [] }],
    });
  });

  it('open 动作在 relay 不可用时以 auto 回退专用 profile', async () => {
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
    // info relay 不可用时注入引擎内建的 auto（不含 relay）
    expect(calls[0]).toEqual({
      action: 'open',
      url: 'https://example.com',
      app: 'auto',
    });
  });

  it('未指定 app 且 relay 已连接时不做注入（引擎按 relay 设置选择）', async () => {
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
    await tool.invoke({ action: 'open', url: 'https://example.com' });
    expect(calls[0]).toEqual({ action: 'open', url: 'https://example.com' });
  });

  it('dedicated 模式未指定 app 时注入 auto，非 relay 的显式 app 原样保留', async () => {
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
      app: 'chromium',
      argv: ['--lang=zh-CN'],
    });
    expect(calls[0]).toEqual({
      action: 'open',
      url: 'https://example.com',
      app: 'auto',
    });
    expect(calls[1]).toEqual({
      action: 'open',
      url: 'https://example.com',
      app: 'chromium',
      argv: ['--lang=zh-CN'],
    });
  });

  it('dedicated 模式连显式 relay 关键字与 relay 端点也改写为 auto', async () => {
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
    await tool.invoke({ action: 'open', url: 'https://example.com', app: 'relay' });
    await tool.invoke({
      action: 'open',
      url: 'https://example.com',
      app: 'http://127.0.0.1:9224/',
    });
    expect(calls[0]).toEqual({ action: 'open', url: 'https://example.com', app: 'auto' });
    expect(calls[1]).toEqual({ action: 'open', url: 'https://example.com', app: 'auto' });
  });

  it('auto + relay 已连接时显式 app 仍按引擎优先级生效', async () => {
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
      app: 'http://127.0.0.1:9222',
      target: 'example',
    });
    expect(calls[0]).toEqual({
      action: 'open',
      url: 'https://example.com',
      app: 'http://127.0.0.1:9222',
      target: 'example',
    });
  });

  it('app 永远以字符串形态下发，绝不注入对象默认值', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    for (const connected of [false, true]) {
      mockRelayState.connected = connected;
      for (const mode of ['auto', 'dedicated'] as const) {
        const tool = createBrowserCapabilityTool(
          { ...makeSession(), getExternalBrowserMode: () => mode },
          factory,
        );
        await tool.invoke({ action: 'open', url: 'https://example.com' });
        await tool.invoke({ action: 'targets' });
      }
    }
    for (const call of calls as Array<Record<string, unknown>>) {
      expect(call.app === undefined || typeof call.app === 'string').toBe(true);
    }
  });

  it('探活命中动态端点时注入会话（browser.relayUrl 运行时层）', async () => {
    const injected: string[] = [];
    const session = {
      ...makeSession(),
      setRelayEndpointUrl: (url: string) => {
        injected.push(url);
      },
    };
    const tool = createBrowserCapabilityTool(session, () => ({
      name: 'browser',
      invoke: async () => ({ content: [] }),
    }));
    await tool.invoke({ action: 'targets' });
    expect(injected).toEqual(['http://127.0.0.1:42521']);
  });

  it('探活端点变化时以最新端点注入（relay 重启换端口场景）', async () => {
    const injected: string[] = [];
    const session = {
      ...makeSession(),
      setRelayEndpointUrl: (url: string) => {
        injected.push(url);
      },
    };
    const tool = createBrowserCapabilityTool(session, () => ({
      name: 'browser',
      invoke: async () => ({ content: [] }),
    }));
    mockRelayState.endpointUrl = 'http://127.0.0.1:44100';
    await tool.invoke({ action: 'targets' });
    expect(injected).toEqual(['http://127.0.0.1:44100']);
  });

  it('open + insecure 命中 relay 时给出明确错误（relay 未转发 Security 域）', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(
      { ...makeSession(), getExternalBrowserMode: () => 'auto' },
      factory,
    );
    mockRelayState.connected = true;
    const result = await tool.invoke({
      action: 'open',
      url: 'https://self-signed.example',
      insecure: true,
    });
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
    const text = result.content[0];
    expect(text.type === 'text' && /Security\.setIgnoreCertificateErrors/.test(text.text)).toBe(true);
    expect(text.type === 'text' && /app: "chromium"/.test(text.text)).toBe(true);
  });

  it('open + insecure + 显式 relay 关键字同样命中错误', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    mockRelayState.connected = true;
    const result = await tool.invoke({
      action: 'open',
      url: 'https://self-signed.example',
      app: 'relay',
      insecure: true,
    });
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  it('open + insecure 在 relay 未连接时放行（auto 兜底自有浏览器）', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(makeSession(), factory);
    const result = await tool.invoke({
      action: 'open',
      url: 'https://self-signed.example',
      insecure: true,
    });
    expect(result.isError).toBe(false);
    expect(calls[0]).toEqual({
      action: 'open',
      url: 'https://self-signed.example',
      app: 'auto',
      insecure: true,
    });
  });

  it('open + insecure 在 dedicated 模式放行（自有浏览器可用）', async () => {
    const calls: unknown[] = [];
    const factory: BrowserPreludeFactory = () => ({
      name: 'browser',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createBrowserCapabilityTool(
      { ...makeSession(), getExternalBrowserMode: () => 'dedicated' },
      factory,
    );
    const result = await tool.invoke({
      action: 'open',
      url: 'https://self-signed.example',
      insecure: true,
    });
    expect(result.isError).toBe(false);
    expect(calls[0]).toEqual({
      action: 'open',
      url: 'https://self-signed.example',
      app: 'auto',
      insecure: true,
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
