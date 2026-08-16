/**
 * @jest-environment node
 */
// info 浏览器 MCP Server - 真实协议级集成测试
// info 通过 MCP client + inMemory transport 连接 server,走 tools/call 验证完整链路
// info 覆盖:工具注册、zod 参数解析、handler 路由、结果序列化、错误处理

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { createBrowserServer } from '../index';
import type { IBrowserController } from '../types';

// info 构造 mock 控制器(全部方法为 jest.fn,便于断言)
function createMockController() {
  return {
    open: jest.fn(),
    execute: jest.fn(),
    screenshot: jest.fn(),
    listTabs: jest.fn(),
    switchTab: jest.fn(),
    closeTab: jest.fn(),
    reset: jest.fn(),
    dispose: jest.fn(),
    fetch: jest.fn(),
  };
}

// info mock 控制器类型
type MockController = ReturnType<typeof createMockController>;

// info 建立真实 MCP client ↔ server 连接
async function connect(controller: MockController) {
  const server = createBrowserServer({
    controller: controller as unknown as IBrowserController,
  });
  const client = new Client({ name: 'browser-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return { client, server };
}

// info callTool 返回类型为联合(运行时必为 CallToolResult),统一收窄
function asResult(result: unknown): CallToolResult {
  return result as CallToolResult;
}

// info 提取结果中的文本内容
function textOf(result: unknown): string {
  const item = asResult(result).content[0];
  return item && item.type === 'text' ? item.text : '';
}

// info 测试组:工具注册
describe('browser MCP: 工具注册', () => {
  let controller: MockController;
  let client: Client;

  beforeEach(async () => {
    controller = createMockController();
    const ctx = await connect(controller);
    client = ctx.client;
  });

  afterEach(async () => {
    await client.close();
  });

  // info 测试用例:注册 9 个工具
  it('listTools 返回全部 9 个工具', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(
      [
        'close_tab',
        'execute',
        'fetch',
        'list_tabs',
        'open',
        'reset',
        'screenshot',
        'snapshot',
        'switch_tab',
      ].sort(),
    );
  });

  // info 测试用例:switch_tab 的 privateMode 为可选参数
  it('switch_tab 的 privateMode 声明为可选', async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === 'switch_tab');
    const schema = tool?.inputSchema as { required?: string[] };
    // info optional 字段仍会出现在 properties,但不会进入 required
    expect(schema.required ?? []).not.toContain('privateMode');
  });
});

// info 测试组:open 工具
describe('browser MCP: open 工具', () => {
  let controller: MockController;
  let client: Client;

  beforeEach(async () => {
    controller = createMockController();
    controller.open.mockResolvedValue({
      currentUrl: 'https://example.com/page',
      title: 'Example',
      tabId: 'tab-1',
    });
    const ctx = await connect(controller);
    client = ctx.client;
  });

  afterEach(async () => {
    await client.close();
  });

  // info 测试用例:无 format 返回导航结果 JSON
  it('无 format 时返回 currentUrl/title/tabId', async () => {
    const result = await client.callTool({
      name: 'open',
      arguments: { url: 'https://example.com' },
    });
    expect(controller.open).toHaveBeenCalledWith('https://example.com', {
      timeout: undefined,
      privateMode: undefined,
      newTab: undefined,
      showWindow: undefined,
      format: undefined,
      selector: undefined,
      maxChars: undefined,
    });
    const payload = JSON.parse(textOf(result)) as {
      currentUrl: string;
      title: string;
      tabId: string;
    };
    expect(payload.currentUrl).toBe('https://example.com/page');
    expect(payload.title).toBe('Example');
    expect(payload.tabId).toBe('tab-1');
  });

  // info 测试用例:带 format 时返回截断后的内容
  it('带 format 时返回 content 且按 maxChars 截断', async () => {
    controller.open.mockResolvedValue({
      currentUrl: 'https://example.com',
      title: 'Example',
      tabId: 'tab-1',
      content: '很长很长的页面内容'.repeat(50),
    });
    const result = await client.callTool({
      name: 'open',
      arguments: { url: 'https://example.com', format: 'markdown', maxChars: 20 },
    });
    expect(controller.open).toHaveBeenCalledWith(
      'https://example.com',
      expect.objectContaining({ format: 'markdown', maxChars: 20 }),
    );
    const payload = JSON.parse(textOf(result)) as { content: string };
    expect(payload.content.length).toBeLessThan('很长很长的页面内容'.repeat(50).length);
  });

  // info 测试用例:控制器抛错时返回 isError
  it('控制器抛错时返回 isError 与错误信息', async () => {
    controller.open.mockRejectedValueOnce(new Error('导航超时'));
    const result = asResult(
      await client.callTool({
        name: 'open',
        arguments: { url: 'https://example.com' },
      }),
    );
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('导航超时');
  });
});

// info 测试组:execute 工具
describe('browser MCP: execute 工具', () => {
  let controller: MockController;
  let client: Client;

  beforeEach(async () => {
    controller = createMockController();
    controller.execute.mockResolvedValue('result-value');
    const ctx = await connect(controller);
    client = ctx.client;
  });

  afterEach(async () => {
    await client.close();
  });

  // info 测试用例:参数解析并返回 JSON 文本
  it('执行代码并返回序列化结果', async () => {
    const result = await client.callTool({
      name: 'execute',
      arguments: { code: 'document.title', timeout: 8000, privateMode: true, tabId: 't1' },
    });
    expect(controller.execute).toHaveBeenCalledWith('document.title', {
      timeout: 8000,
      privateMode: true,
      tabId: 't1',
    });
    expect(textOf(result)).toBe('"result-value"');
  });

  // info 测试用例:null 结果转为字符串 "null"
  it('null 结果序列化为 "null"', async () => {
    controller.execute.mockResolvedValueOnce(null);
    const result = await client.callTool({
      name: 'execute',
      arguments: { code: 'return null' },
    });
    expect(textOf(result)).toBe('null');
  });
});

// info 测试组:screenshot 工具
describe('browser MCP: screenshot 工具', () => {
  let controller: MockController;
  let client: Client;

  beforeEach(async () => {
    controller = createMockController();
    controller.screenshot.mockResolvedValue({
      data: 'base64data',
      mimeType: 'image/png',
    });
    const ctx = await connect(controller);
    client = ctx.client;
  });

  afterEach(async () => {
    await client.close();
  });

  // info 测试用例:返回 MCP image 内容块
  it('返回 image 类型内容', async () => {
    const result = asResult(
      await client.callTool({
        name: 'screenshot',
        arguments: { format: 'jpeg', quality: 80, fullPage: true },
      }),
    );
    expect(controller.screenshot).toHaveBeenCalledWith({
      fullPage: true,
      format: 'jpeg',
      quality: 80,
      privateMode: undefined,
      tabId: undefined,
    });
    const image = result.content[0] as { type: 'image'; data: string; mimeType: string };
    expect(image.type).toBe('image');
    expect(image.data).toBe('base64data');
    expect(image.mimeType).toBe('image/png');
  });
});

// info 测试组:标签页管理工具
describe('browser MCP: 标签页管理工具', () => {
  let controller: MockController;
  let client: Client;

  beforeEach(async () => {
    controller = createMockController();
    controller.listTabs.mockResolvedValue([
      { tabId: 'tab-1', url: 'https://a.com', title: 'A' },
    ]);
    const ctx = await connect(controller);
    client = ctx.client;
  });

  afterEach(async () => {
    await client.close();
  });

  // info 测试用例:list_tabs 返回标签数组 JSON
  it('list_tabs 返回标签数组', async () => {
    const result = await client.callTool({ name: 'list_tabs', arguments: {} });
    const tabs = JSON.parse(textOf(result)) as Array<{ tabId: string }>;
    expect(tabs).toHaveLength(1);
    expect(tabs[0].tabId).toBe('tab-1');
  });

  // info 测试用例:switch_tab 不传 privateMode 时默认 false
  it('switch_tab 未传 privateMode 时使用 false', async () => {
    const result = await client.callTool({
      name: 'switch_tab',
      arguments: { tabId: 'tab-1' },
    });
    expect(controller.switchTab).toHaveBeenCalledWith(false, 'tab-1');
    expect(textOf(result)).toContain('tab-1');
  });

  // info 测试用例:close_tab 不传 privateMode 时默认 false
  it('close_tab 未传 privateMode 时使用 false', async () => {
    const result = await client.callTool({
      name: 'close_tab',
      arguments: { tabId: 'tab-1' },
    });
    expect(controller.closeTab).toHaveBeenCalledWith(false, 'tab-1');
    expect(textOf(result)).toContain('tab-1');
  });
});

// info 测试组:reset 工具
describe('browser MCP: reset 工具', () => {
  let controller: MockController;
  let client: Client;

  beforeEach(async () => {
    controller = createMockController();
    const ctx = await connect(controller);
    client = ctx.client;
  });

  afterEach(async () => {
    await client.close();
  });

  // info 测试用例:reset 传参透传
  it('reset 透传 privateMode 与 tabId', async () => {
    await client.callTool({
      name: 'reset',
      arguments: { privateMode: true, tabId: 'tab-x' },
    });
    expect(controller.reset).toHaveBeenCalledWith(true, 'tab-x');
  });

  // info 测试用例:reset 无参数时传 undefined
  it('reset 无参数时透传 undefined', async () => {
    await client.callTool({ name: 'reset', arguments: {} });
    expect(controller.reset).toHaveBeenCalledWith(undefined, undefined);
  });
});

// info 测试组:fetch 工具
describe('browser MCP: fetch 工具', () => {
  let controller: MockController;
  let client: Client;

  beforeEach(async () => {
    controller = createMockController();
    controller.fetch.mockResolvedValue({
      tabId: 'tab-fetched',
      content: '# 标题\n\n正文',
    });
    const ctx = await connect(controller);
    client = ctx.client;
  });

  afterEach(async () => {
    await client.close();
  });

  // info 测试用例:fetch 默认 markdown 格式
  it('fetch 未指定 format 时默认 markdown', async () => {
    const result = await client.callTool({
      name: 'fetch',
      arguments: { url: 'https://example.com' },
    });
    expect(controller.fetch).toHaveBeenCalledWith(
      'https://example.com',
      'markdown',
      expect.objectContaining({}),
    );
    const payload = JSON.parse(textOf(result)) as { tabId: string; content: string };
    expect(payload.tabId).toBe('tab-fetched');
    expect(payload.content).toContain('标题');
  });
});

// info 测试组:snapshot 工具
describe('browser MCP: snapshot 工具', () => {
  let controller: MockController;
  let client: Client;

  beforeEach(async () => {
    controller = createMockController();
    controller.execute.mockResolvedValue('[1] link: 首页 (https://a.com)\n# 标题');
    const ctx = await connect(controller);
    client = ctx.client;
  });

  afterEach(async () => {
    await client.close();
  });

  // info 测试用例:无 selector 时注入 document.body 根元素
  it('无 selector 时脚本作用于整个页面', async () => {
    const result = await client.callTool({ name: 'snapshot', arguments: {} });
    const script = (controller.execute as jest.Mock).mock.calls[0][0] as string;
    expect(script).toContain('walk(document.body)');
    expect(textOf(result)).toContain('[1] link: 首页');
  });

  // info 测试用例:带 selector 时脚本注入 querySelector
  it('带 selector 时脚本限定范围', async () => {
    await client.callTool({
      name: 'snapshot',
      arguments: { selector: '#main', maxChars: 100 },
    });
    expect(controller.execute).toHaveBeenCalledWith(
      expect.stringContaining('document.querySelector("#main")'),
      { timeout: 10000, privateMode: undefined, tabId: undefined },
    );
  });
});
