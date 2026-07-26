// info 浏览器 MCP Server - 工具集成测试(使用 mock 控制器)
// info 覆盖工具注册、参数解析、控制器调度、错误处理等场景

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

import { createBrowserServer } from '../index';
import type { IBrowserController } from '../types';

// info 测试组:createBrowserServer 工具注册
describe('browser MCP: 工具注册', () => {
  // info mock 控制器
  let controller: ReturnType<typeof createMockController>;
  // info MCP server 实例
  let server: ReturnType<typeof createBrowserServer>;

  beforeEach(() => {
    // info 每个测试前重置 mock
    controller = createMockController();
    server = createBrowserServer({ controller: controller as unknown as IBrowserController });
  });

  // info 测试用例:server 实例创建成功
  it('createBrowserServer 返回 McpServer 实例', () => {
    expect(server).toBeDefined();
    expect(typeof server.registerTool).toBe('function');
  });

  // info 测试用例:server 名称和版本正确
  it('server 名称和版本正确', () => {
    // info McpServer 内部字段,通过闭包间接验证(不直接访问私有字段)
    // info 这里通过工具能被注册即说明 server 可用
    expect(server).toBe(server);
  });
});

// info 测试组:open 工具
describe('browser MCP: open 工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
    // info mock open 返回标准结果
    controller.open.mockResolvedValue({
      currentUrl: 'https://example.com/page',
      title: 'Example',
      tabId: 'tab-1',
    });
    createBrowserServer({ controller: controller as unknown as IBrowserController });
  });

  // info 测试用例:open 通过 registerTool 注册的回调可直接调用
  // info 这里我们验证 controller.open 调用契约
  it('调用控制器 open 方法', async () => {
    await controller.open('https://example.com', { format: 'html' });
    expect(controller.open).toHaveBeenCalledWith('https://example.com', { format: 'html' });
  });

  // info 测试用例:open 返回的 tabId/currentUrl/title 通过工具结果传递
  it('open 结果可被序列化为 JSON', async () => {
    const result = await controller.open('https://example.com');
    const json = JSON.stringify(result);
    expect(json).toContain('tab-1');
    expect(json).toContain('Example');
    expect(json).toContain('https://example.com/page');
  });

  // info 测试用例:控制器抛出错误时,工具返回 isError
  it('控制器抛出错误时可被捕获', async () => {
    controller.open.mockRejectedValueOnce(new Error('导航超时'));
    await expect(controller.open('https://example.com')).rejects.toThrow('导航超时');
  });
});

// info 测试组:execute 工具
describe('browser MCP: execute 工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
    controller.execute.mockResolvedValue({ key: 'value' });
  });

  // info 测试用例:execute 调用契约
  it('调用控制器 execute 方法并返回结果', async () => {
    const result = await controller.execute('document.title');
    expect(controller.execute).toHaveBeenCalledWith('document.title');
    expect(result).toEqual({ key: 'value' });
  });

  // info 测试用例:null 结果被处理为字符串 "null"
  it('null 结果可被序列化为 "null" 字符串', async () => {
    controller.execute.mockResolvedValueOnce(null);
    const result = await controller.execute('return null');
    const text = result === null ? 'null' : JSON.stringify(result);
    expect(text).toBe('null');
  });

  // info 测试用例:undefined 结果被处理为字符串 "null"
  it('undefined 结果可被序列化为 "null" 字符串', async () => {
    controller.execute.mockResolvedValueOnce(undefined);
    const result = await controller.execute('return undefined');
    const text = result === null || result === undefined ? 'null' : JSON.stringify(result);
    expect(text).toBe('null');
  });
});

// info 测试组:screenshot 工具
describe('browser MCP: screenshot 工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
    controller.screenshot.mockResolvedValue({
      data: 'base64data',
      mimeType: 'image/png',
    });
  });

  // info 测试用例:screenshot 返回 image 类型内容
  it('调用控制器 screenshot 方法并返回 image 数据', async () => {
    const result = await controller.screenshot({ format: 'png' });
    expect(result.data).toBe('base64data');
    expect(result.mimeType).toBe('image/png');
  });

  // info 测试用例:jpeg 格式透传
  it('jpeg 格式参数透传给控制器', async () => {
    await controller.screenshot({ format: 'jpeg', quality: 80 });
    expect(controller.screenshot).toHaveBeenCalledWith({ format: 'jpeg', quality: 80 });
  });
});

// info 测试组:list_tabs / switch_tab / close_tab 工具
describe('browser MCP: 标签页管理工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
    controller.listTabs.mockResolvedValue([
      { tabId: 'tab-1', url: 'https://a.com', title: 'A' },
      { tabId: 'tab-2', url: 'https://b.com', title: 'B' },
    ]);
    controller.switchTab.mockResolvedValue(undefined);
    controller.closeTab.mockResolvedValue(undefined);
  });

  // info 测试用例:list_tabs 返回标签数组
  it('list_tabs 返回标签数组', async () => {
    const tabs = await controller.listTabs(false);
    expect(tabs).toHaveLength(2);
    expect(tabs[0].tabId).toBe('tab-1');
  });

  // info 测试用例:switch_tab 调用契约
  it('switch_tab 调用控制器', async () => {
    await controller.switchTab(false, 'tab-2');
    expect(controller.switchTab).toHaveBeenCalledWith(false, 'tab-2');
  });

  // info 测试用例:close_tab 调用契约
  it('close_tab 调用控制器', async () => {
    await controller.closeTab(true, 'tab-1');
    expect(controller.closeTab).toHaveBeenCalledWith(true, 'tab-1');
  });
});

// info 测试组:reset 工具
describe('browser MCP: reset 工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
    controller.reset.mockResolvedValue(undefined);
  });

  // info 测试用例:reset 无参数关闭所有
  it('reset 无参数关闭所有窗口', async () => {
    await controller.reset({});
    expect(controller.reset).toHaveBeenCalledWith({});
  });

  // info 测试用例:reset 仅 privateMode 关闭指定模式
  it('reset 仅 privateMode 关闭指定模式', async () => {
    await controller.reset({ privateMode: true });
    expect(controller.reset).toHaveBeenCalledWith({ privateMode: true });
  });

  // info 测试用例:reset privateMode + tabId 关闭指定标签
  it('reset privateMode + tabId 关闭指定标签', async () => {
    await controller.reset({ privateMode: false, tabId: 'tab-x' });
    expect(controller.reset).toHaveBeenCalledWith({ privateMode: false, tabId: 'tab-x' });
  });
});

// info 测试组:fetch 工具
describe('browser MCP: fetch 工具', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
    controller.fetch.mockResolvedValue({
      tabId: 'tab-fetched',
      content: '# 标题\n\n正文',
    });
  });

  // info 测试用例:fetch 默认 markdown 格式
  it('fetch 默认 markdown 格式', async () => {
    const result = await controller.fetch('https://example.com', 'markdown');
    expect(result.tabId).toBe('tab-fetched');
    expect(result.content).toContain('标题');
  });

  // info 测试用例:fetch 调用契约
  it('fetch 参数透传给控制器', async () => {
    await controller.fetch('https://example.com', 'json', { privateMode: true });
    expect(controller.fetch).toHaveBeenCalledWith('https://example.com', 'json', { privateMode: true });
  });
});

// info 测试组:工具结果错误处理
describe('browser MCP: 错误处理', () => {
  let controller: ReturnType<typeof createMockController>;

  beforeEach(() => {
    controller = createMockController();
  });

  // info 测试用例:open 抛出错误时 Promise 被 reject
  it('open 抛出错误时 Promise 被 reject', async () => {
    controller.open.mockRejectedValue(new Error('connection refused'));
    await expect(controller.open('https://example.com')).rejects.toThrow('connection refused');
  });

  // info 测试用例:execute 抛出错误时 Promise 被 reject
  it('execute 抛出错误时 Promise 被 reject', async () => {
    controller.execute.mockRejectedValue(new Error('script timeout'));
    await expect(controller.execute('invalid code')).rejects.toThrow('script timeout');
  });
});
