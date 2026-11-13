/**
 * @jest-environment node
 */
// info McpClientRuntime.getPrompt 单元测试
// info 覆盖:声明参数位置映射 / 显式 args 透传 / 空参数省略 arguments / 未连接报错

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock ServerLogBuffer 避免真实文件操作
jest.mock('../ServerLogBuffer', () => ({
  mcpServerLogBuffer: {
    append: jest.fn(),
    get: jest.fn().mockReturnValue([]),
    clearAll: jest.fn(),
  },
}));

// info mock McpServerStore 避免数据库依赖
jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: jest.fn().mockResolvedValue(null),
    getAll: jest.fn().mockResolvedValue([]),
    updateConfig: jest.fn().mockResolvedValue(undefined),
  },
}));

// info mock transport 创建函数,避免真实网络连接
jest.mock('../transport/index', () => ({
  createTransport: jest.fn().mockRejectedValue(new Error('test-mock')),
}));

import { McpClientRuntime } from '../McpClientRuntime';
import type { McpPrompt } from '../types';

// info mock client 需要 getPrompt 与 listPrompts 方法
interface MockPromptClient {
  getPrompt: jest.Mock;
  listPrompts?: jest.Mock;
}

// info 运行时内部状态桥接
interface McpClientRuntimeInternals {
  servers: Map<string, {
    config: { id: string; name: string; isBuiltin?: boolean; isTrusted?: boolean; transport?: string };
    client: MockPromptClient | null;
    status: string;
    tools: unknown[];
    reconnectAttempts: number;
    reconnectTimer: ReturnType<typeof setTimeout> | null;
    healthCheckTimer: ReturnType<typeof setInterval> | null;
    resources: unknown[];
    prompts: McpPrompt[];
    lastError: string | null;
    version: string | null;
  }>;
}

// info 获取内部状态
function getInternals(): McpClientRuntimeInternals {
  return McpClientRuntime as unknown as McpClientRuntimeInternals;
}

// info 构造带声明参数的提示缓存
const PROMPTS: McpPrompt[] = [
  { name: 'review', arguments: [{ name: 'path', required: true }, { name: 'mode' }] },
];

// info 注入托管 server 与 mock client
function injectServer(serverId: string, client: MockPromptClient, prompts: McpPrompt[] = PROMPTS): void {
  getInternals().servers.set(serverId, {
    config: { id: serverId, name: `test-${serverId}`, isBuiltin: false, isTrusted: true, transport: 'stdio' },
    client,
    status: 'connected',
    tools: [],
    reconnectAttempts: 0,
    reconnectTimer: null,
    healthCheckTimer: null,
    resources: [],
    prompts,
    lastError: null,
    version: null,
  });
}

// info 构造 getPrompt mock
function makeClient(): MockPromptClient {
  return {
    getPrompt: jest.fn().mockResolvedValue({
      messages: [{ role: 'user', content: { type: 'text', text: 'ok' } }],
    }),
  };
}

// info 构造带 prompts/list 的 mock client
function makeClientWithList(listPrompts: jest.Mock): MockPromptClient {
  return { ...makeClient(), listPrompts };
}

// info 构造 prompts/list 成功回包
function listResult(): { prompts: Array<{ name: string; arguments: Array<{ name: string }> }> } {
  return { prompts: [{ name: 'review', arguments: [{ name: 'path' }, { name: 'mode' }] }] };
}

// info 每个用例后清理单例状态
afterEach(() => {
  getInternals().servers.clear();
  jest.restoreAllMocks();
});

describe('McpClientRuntime.getPrompt 参数贯通', () => {
  // info 位置 token 按缓存中的声明参数映射后透传
  it('位置 token 按声明参数映射透传', async () => {
    const client = makeClient();
    injectServer('srv-prompt-1', client);

    await McpClientRuntime.getPrompt({
      serverId: 'srv-prompt-1',
      name: 'review',
      tokens: ['src/app.ts', 'strict'],
    });

    expect(client.getPrompt).toHaveBeenCalledWith({
      name: 'review',
      arguments: { path: 'src/app.ts', mode: 'strict' },
    });
  });

  // info 显式 args 与 token 合并，显式参数优先
  it('显式 args 优先并合并位置 token', async () => {
    const client = makeClient();
    injectServer('srv-prompt-2', client);

    await McpClientRuntime.getPrompt({
      serverId: 'srv-prompt-2',
      name: 'review',
      args: { path: 'explicit.ts' },
      tokens: ['positional.ts'],
    });

    expect(client.getPrompt).toHaveBeenCalledWith({
      name: 'review',
      arguments: { path: 'explicit.ts', mode: 'positional.ts' },
    });
  });

  // info 无参数时不携带 arguments 字段
  it('无参数时省略 arguments 字段', async () => {
    const client = makeClient();
    injectServer('srv-prompt-3', client);

    await McpClientRuntime.getPrompt({ serverId: 'srv-prompt-3', name: 'review' });

    expect(client.getPrompt).toHaveBeenCalledWith({ name: 'review' });
  });

  // info 缓存缺失声明参数时按具名 token 透传
  it('未缓存声明参数时仅保留具名 token', async () => {
    const client = makeClient();
    injectServer('srv-prompt-4', client, []);

    await McpClientRuntime.getPrompt({
      serverId: 'srv-prompt-4',
      name: 'review',
      tokens: ['mode=strict', 'ignored'],
    });

    expect(client.getPrompt).toHaveBeenCalledWith({
      name: 'review',
      arguments: { mode: 'strict' },
    });
  });

  // info server 未连接时给出明确错误
  it('server 未连接时抛错', async () => {
    await expect(
      McpClientRuntime.getPrompt({ serverId: 'missing', name: 'review' }),
    ).rejects.toThrow(/未连接/);
  });
});

describe('McpClientRuntime.getPrompt 提示列表缓存', () => {
  // info 首次按需拉取后回写缓存，连续两次调用只拉一次 prompts/list
  it('连续两次 getPrompt 只拉一次 prompts/list 并回写缓存', async () => {
    const listPrompts = jest.fn().mockResolvedValue(listResult());
    const client = makeClientWithList(listPrompts);
    injectServer('srv-cache-1', client, []);

    await McpClientRuntime.getPrompt({
      serverId: 'srv-cache-1',
      name: 'review',
      tokens: ['src/app.ts', 'strict'],
    });
    await McpClientRuntime.getPrompt({
      serverId: 'srv-cache-1',
      name: 'review',
      tokens: ['other.ts', 'loose'],
    });

    expect(listPrompts).toHaveBeenCalledTimes(1);
    expect(getInternals().servers.get('srv-cache-1')?.prompts).toEqual([
      { name: 'review', arguments: [{ name: 'path' }, { name: 'mode' }] },
    ]);
    expect(client.getPrompt).toHaveBeenLastCalledWith({
      name: 'review',
      arguments: { path: 'other.ts', mode: 'loose' },
    });
  });

  // info 拉取失败后短 TTL 内不重复拉取
  it('prompts/list 失败后 TTL 内不重拉', async () => {
    const listPrompts = jest.fn().mockRejectedValue(new Error('list-failed'));
    const client = makeClientWithList(listPrompts);
    injectServer('srv-cache-2', client, []);

    await McpClientRuntime.getPrompt({
      serverId: 'srv-cache-2',
      name: 'review',
      tokens: ['src/app.ts'],
    });
    await McpClientRuntime.getPrompt({
      serverId: 'srv-cache-2',
      name: 'review',
      tokens: ['src/app.ts'],
    });

    expect(listPrompts).toHaveBeenCalledTimes(1);
  });
});
