/**
 * @jest-environment node
 */
// info 浏览器 MCP Server - 工具注册与处理器测试(TDD)
// info 按照 cherry-studio 参考模式,覆盖工具注册、参数校验、输出格式、控制器交互

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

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
    fetch: jest.fn(),
  };
}

import type { IBrowserController } from '../types';
import type { ToolContent } from '../tools/utils';
import { toolDefinitions, toolHandlers } from '../tools/registry';

// info 辅助函数：从 ToolContent 联合类型中提取文本内容
function getText(content: ToolContent): string {
  return (content as { type: 'text'; text: string }).text;
}

// info 测试组:工具注册表
describe('browser MCP: 工具注册表', () => {
  // info 期望的工具名称列表
  const expectedToolNames = [
    'open',
    'execute',
    'screenshot',
    'snapshot',
    'list_tabs',
    'switch_tab',
    'close_tab',
    'reset',
  ];

  // info 测试用例:所有 8 个工具已注册
  it('所有 8 个工具已注册', () => {
    expect(toolDefinitions).toHaveLength(8);
    const names = toolDefinitions.map((t) => t.name);
    for (const expected of expectedToolNames) {
      expect(names).toContain(expected);
    }
  });

  // info 测试用例:所有工具都有对应的 handler
  it('所有工具都有对应的 handler', () => {
    for (const tool of toolDefinitions) {
      expect(toolHandlers[tool.name]).toBeDefined();
      expect(typeof toolHandlers[tool.name]).toBe('function');
    }
  });

  // info 测试用例:每个工具有正确的 name/description/inputSchema
  it('每个工具有 name/description/inputSchema', () => {
    for (const tool of toolDefinitions) {
      expect(typeof tool.name).toBe('string');
      expect(tool.name.length).toBeGreaterThan(0);
      expect(typeof tool.description).toBe('string');
      expect(tool.description.length).toBeGreaterThan(0);
      expect(tool.inputSchema).toBeDefined();
      expect(tool.inputSchema.type).toBe('object');
    }
  });
});

// info 测试组:open 工具
describe('browser MCP: open 工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
  });

  // info 测试用例:open 工具定义
  it('open 工具定义正确', () => {
    const def = toolDefinitions.find((t) => t.name === 'open');
    expect(def).toBeDefined();
    expect(def!.inputSchema.properties).toHaveProperty('url');
    expect(def!.inputSchema.required).toContain('url');
  });

  // info 测试用例:open 基本 URL 打开
  it('基本 URL 打开返回 tabId/currentUrl/title', async () => {
    controller.open.mockResolvedValue({
      currentUrl: 'https://example.com',
      title: 'Example',
      tabId: 'tab-1',
    });

    const handler = toolHandlers.open;
    const result = await handler(controller as unknown as IBrowserController, { url: 'https://example.com' });

    expect(result.isError).toBe(false);
    const text = getText(result.content[0]);
    const parsed = JSON.parse(text);
    expect(parsed.currentUrl).toBe('https://example.com');
    expect(parsed.title).toBe('Example');
    expect(parsed.tabId).toBe('tab-1');
  });

  // info 测试用例:open 带 format 返回内容
  it('open 带 format 返回 tabId 和 content', async () => {
    controller.open.mockResolvedValue({
      currentUrl: 'https://example.com',
      title: 'Example',
      tabId: 'tab-2',
      content: '<html>Hello</html>',
    });

    const handler = toolHandlers.open;
    const result = await handler(controller as unknown as IBrowserController, {
      url: 'https://example.com',
      format: 'html',
    });

    expect(result.isError).toBe(false);
    const text = getText(result.content[0]);
    const parsed = JSON.parse(text);
    expect(parsed.tabId).toBe('tab-2');
    expect(parsed.content).toBe('<html>Hello</html>');
  });

  // info 测试用例:open 错误处理
  it('open 控制器抛错时返回 isError', async () => {
    controller.open.mockRejectedValue(new Error('连接超时'));

    const handler = toolHandlers.open;
    const result = await handler(controller as unknown as IBrowserController, {
      url: 'https://invalid.example.com',
    });

    expect(result.isError).toBe(true);
    expect(getText(result.content[0])).toContain('连接超时');
  });
});

// info 测试组:execute 工具
describe('browser MCP: execute 工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
  });

  // info 测试用例:execute 工具定义
  it('execute 工具定义正确', () => {
    const def = toolDefinitions.find((t) => t.name === 'execute');
    expect(def).toBeDefined();
    expect(def!.inputSchema.properties).toHaveProperty('code');
    expect(def!.inputSchema.required).toContain('code');
  });

  // info 测试用例:execute 执行 JS 返回结果
  it('execute 执行 JS 返回结果', async () => {
    controller.execute.mockResolvedValue('hello world');

    const handler = toolHandlers.execute;
    const result = await handler(controller as unknown as IBrowserController, {
      code: 'document.title',
    });

    expect(result.isError).toBe(false);
    expect(getText(result.content[0])).toBe('"hello world"');
  });

  // info 测试用例:execute 返回 null
  it('execute 返回 null 时序列化为 "null"', async () => {
    controller.execute.mockResolvedValue(null);

    const handler = toolHandlers.execute;
    const result = await handler(controller as unknown as IBrowserController, {
      code: 'return null',
    });

    expect(result.isError).toBe(false);
    expect(getText(result.content[0])).toBe('null');
  });

  // info 测试用例:execute 返回对象
  it('execute 返回对象时序列化为 JSON', async () => {
    controller.execute.mockResolvedValue({ key: 'value', num: 42 });

    const handler = toolHandlers.execute;
    const result = await handler(controller as unknown as IBrowserController, {
      code: 'return {key: "value"}',
    });

    expect(result.isError).toBe(false);
    const parsed = JSON.parse(getText(result.content[0]));
    expect(parsed).toEqual({ key: 'value', num: 42 });
  });
});

// info 测试组:screenshot 工具
describe('browser MCP: screenshot 工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
  });

  // info 测试用例:screenshot 工具定义
  it('screenshot 工具定义正确', () => {
    const def = toolDefinitions.find((t) => t.name === 'screenshot');
    expect(def).toBeDefined();
    expect(def!.inputSchema.properties).toHaveProperty('fullPage');
    expect(def!.inputSchema.properties).toHaveProperty('format');
  });

  // info 测试用例:screenshot 返回 image 类型内容
  it('screenshot 返回 image 类型内容', async () => {
    controller.screenshot.mockResolvedValue({
      data: 'base64imagedata',
      mimeType: 'image/png',
    });

    const handler = toolHandlers.screenshot;
    const result = await handler(controller as unknown as IBrowserController, {
      format: 'png',
    });

    expect(result.isError).toBe(false);
    expect(result.content[0].type).toBe('image');
    expect((result.content[0] as { data: string }).data).toBe('base64imagedata');
    expect((result.content[0] as { mimeType: string }).mimeType).toBe('image/png');
  });

  // info 测试用例:screenshot jpeg 格式
  it('screenshot jpeg 格式返回 image/jpeg', async () => {
    controller.screenshot.mockResolvedValue({
      data: 'jpegdata',
      mimeType: 'image/jpeg',
    });

    const handler = toolHandlers.screenshot;
    const result = await handler(controller as unknown as IBrowserController, {
      format: 'jpeg',
      quality: 85,
    });

    expect(result.isError).toBe(false);
    expect((result.content[0] as { mimeType: string }).mimeType).toBe('image/jpeg');
  });
});

// info 测试组:snapshot 工具
describe('browser MCP: snapshot 工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
  });

  // info 测试用例:snapshot 工具定义
  it('snapshot 工具定义正确', () => {
    const def = toolDefinitions.find((t) => t.name === 'snapshot');
    expect(def).toBeDefined();
    expect(def!.inputSchema.properties).toHaveProperty('selector');
    expect(def!.inputSchema.properties).toHaveProperty('maxChars');
  });

  // info 测试用例:snapshot 返回文本快照
  it('snapshot 返回文本快照', async () => {
    controller.execute.mockResolvedValue('[1] link: Home (https://example.com)\n[2] button: Submit');

    const handler = toolHandlers.snapshot;
    const result = await handler(controller as unknown as IBrowserController, {});

    expect(result.isError).toBe(false);
    expect(getText(result.content[0])).toContain('[1] link');
    expect(getText(result.content[0])).toContain('[2] button');
  });

  // info 测试用例:snapshot 带 selector
  it('snapshot 带 selector 传递正确参数', async () => {
    controller.execute.mockResolvedValue('search result');

    const handler = toolHandlers.snapshot;
    const result = await handler(controller as unknown as IBrowserController, {
      selector: '#search',
    });

    expect(result.isError).toBe(false);
    expect(controller.execute).toHaveBeenCalled();
    const callArgs = controller.execute.mock.calls[0];
    expect(callArgs[0]).toContain('#search');
  });
});

// info 测试组:标签页管理工具
describe('browser MCP: 标签页管理工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
  });

  // info 测试用例:list_tabs 工具定义
  it('list_tabs 工具定义正确', () => {
    const def = toolDefinitions.find((t) => t.name === 'list_tabs');
    expect(def).toBeDefined();
    expect(def!.inputSchema.properties).toHaveProperty('privateMode');
  });

  // info 测试用例:list_tabs 返回标签数组
  it('list_tabs 返回标签数组', async () => {
    controller.listTabs.mockResolvedValue([
      { tabId: 'tab-1', url: 'https://a.com', title: 'A' },
      { tabId: 'tab-2', url: 'https://b.com', title: 'B' },
    ]);

    const handler = toolHandlers.list_tabs;
    const result = await handler(controller as unknown as IBrowserController, { privateMode: false });

    expect(result.isError).toBe(false);
    const parsed = JSON.parse(getText(result.content[0]));
    expect(parsed).toHaveLength(2);
    expect(parsed[0].tabId).toBe('tab-1');
  });

  // info 测试用例:switch_tab 工具定义
  it('switch_tab 工具定义正确', () => {
    const def = toolDefinitions.find((t) => t.name === 'switch_tab');
    expect(def).toBeDefined();
    expect(def!.inputSchema.required).toContain('tabId');
  });

  // info 测试用例:switch_tab 切换成功
  it('switch_tab 切换成功', async () => {
    controller.switchTab.mockResolvedValue(undefined);

    const handler = toolHandlers.switch_tab;
    const result = await handler(controller as unknown as IBrowserController, {
      tabId: 'tab-2',
      privateMode: false,
    });

    expect(result.isError).toBe(false);
    expect(getText(result.content[0])).toContain('tab-2');
    expect(controller.switchTab).toHaveBeenCalledWith(false, 'tab-2');
  });

  // info 测试用例:close_tab 工具定义
  it('close_tab 工具定义正确', () => {
    const def = toolDefinitions.find((t) => t.name === 'close_tab');
    expect(def).toBeDefined();
    expect(def!.inputSchema.required).toContain('tabId');
  });

  // info 测试用例:close_tab 关闭成功
  it('close_tab 关闭成功', async () => {
    controller.closeTab.mockResolvedValue(undefined);

    const handler = toolHandlers.close_tab;
    const result = await handler(controller as unknown as IBrowserController, {
      tabId: 'tab-1',
      privateMode: true,
    });

    expect(result.isError).toBe(false);
    expect(getText(result.content[0])).toContain('tab-1');
    expect(controller.closeTab).toHaveBeenCalledWith(true, 'tab-1');
  });
});

// info 测试组:reset 工具
describe('browser MCP: reset 工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
  });

  // info 测试用例:reset 工具定义
  it('reset 工具定义正确', () => {
    const def = toolDefinitions.find((t) => t.name === 'reset');
    expect(def).toBeDefined();
    expect(def!.inputSchema.properties).toHaveProperty('privateMode');
    expect(def!.inputSchema.properties).toHaveProperty('tabId');
  });

  // info 测试用例:reset 无参数关闭所有
  it('reset 无参数关闭所有', async () => {
    controller.reset.mockResolvedValue(undefined);

    const handler = toolHandlers.reset;
    const result = await handler(controller as unknown as IBrowserController, {});

    expect(result.isError).toBe(false);
    expect(getText(result.content[0])).toBe('reset');
    expect(controller.reset).toHaveBeenCalledWith(undefined, undefined);
  });

  // info 测试用例:reset 仅 privateMode
  it('reset 仅 privateMode 关闭指定模式', async () => {
    controller.reset.mockResolvedValue(undefined);

    const handler = toolHandlers.reset;
    const result = await handler(controller as unknown as IBrowserController, {
      privateMode: true,
    });

    expect(result.isError).toBe(false);
    expect(controller.reset).toHaveBeenCalledWith(true, undefined);
  });

  // info 测试用例:reset privateMode + tabId
  it('reset privateMode + tabId 关闭指定标签', async () => {
    controller.reset.mockResolvedValue(undefined);

    const handler = toolHandlers.reset;
    const result = await handler(controller as unknown as IBrowserController, {
      privateMode: false,
      tabId: 'tab-x',
    });

    expect(result.isError).toBe(false);
    expect(controller.reset).toHaveBeenCalledWith(false, 'tab-x');
  });
});

// info 测试组:错误处理
describe('browser MCP: 错误处理', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
  });

  // info 测试用例:execute 错误返回 isError
  it('execute 错误返回 isError', async () => {
    controller.execute.mockRejectedValue(new Error('脚本执行超时'));

    const handler = toolHandlers.execute;
    const result = await handler(controller as unknown as IBrowserController, {
      code: 'while(true){}',
    });

    expect(result.isError).toBe(true);
    expect(getText(result.content[0])).toContain('脚本执行超时');
  });

  // info 测试用例:screenshot 错误返回 isError
  it('screenshot 错误返回 isError', async () => {
    controller.screenshot.mockRejectedValue(new Error('截图失败'));

    const handler = toolHandlers.screenshot;
    const result = await handler(controller as unknown as IBrowserController, {});

    expect(result.isError).toBe(true);
    expect(getText(result.content[0])).toContain('截图失败');
  });

  // info 测试用例:list_tabs 错误返回 isError
  it('list_tabs 错误返回 isError', async () => {
    controller.listTabs.mockRejectedValue(new Error('窗口未找到'));

    const handler = toolHandlers.list_tabs;
    const result = await handler(controller as unknown as IBrowserController, {});

    expect(result.isError).toBe(true);
    expect(getText(result.content[0])).toContain('窗口未找到');
  });
});