/**
 * @jest-environment node
 */
// info McpClientRuntime.doConnect 传输选择逻辑 TDD 测试
// info 覆盖:stdio/inMemory 直连(不降级) / sse/streamableHttp 使用 getTransportCandidates 候选 / 内置 server 直连

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock ServerLogBuffer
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

// info mock SDK Client 避免真实连接
jest.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: jest.fn().mockImplementation(() => ({
    connect: jest.fn().mockResolvedValue(undefined),
    listTools: jest.fn().mockResolvedValue({ tools: [] }),
    listResources: jest.fn().mockResolvedValue({ resources: [] }),
    listPrompts: jest.fn().mockResolvedValue({ prompts: [] }),
    getServerVersion: jest.fn().mockReturnValue({ version: '1.0.0' }),
    ping: jest.fn().mockResolvedValue({}),
    close: jest.fn().mockResolvedValue(undefined),
    setNotificationHandler: jest.fn(),
  })),
}));

// info mock transport:模拟 runTransportFallback 的真实降级语义,记录 getTransportCandidates 与 createTransport 调用
jest.mock('../transport/index', () => ({
  createTransport: jest.fn(),
  getTransportCandidates: jest.fn(),
  isTransportFallbackError: jest.fn().mockReturnValue(false),
  runTransportFallback: jest.fn(async (
    candidates: readonly string[] | null,
    attempt: (type: string | undefined) => Promise<unknown>,
  ) => {
    if (!candidates || candidates.length === 0) {
      return attempt(undefined);
    }
    let lastErr: unknown;
    for (const type of candidates) {
      try {
        return await attempt(type);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }),
}));

import { McpClientRuntime } from '../McpClientRuntime';
import { createTransport, getTransportCandidates } from '../transport/index';
import { McpServerStore } from '../../../nodeServer/store/ai/mcp';
import type { McpServerConfig } from '../types';

// info 类型桥接
interface McpClientRuntimeInternals {
  servers: Map<string, {
    config: McpServerConfig;
    client: unknown;
    status: string;
    tools: unknown[];
    reconnectAttempts: number;
    reconnectTimer: ReturnType<typeof setTimeout> | null;
    healthCheckTimer: ReturnType<typeof setInterval> | null;
    resources: unknown[];
    prompts: unknown[];
    lastError: string | null;
    version: string | null;
  }>;
}

function getInternals(): McpClientRuntimeInternals {
  return McpClientRuntime as unknown as McpClientRuntimeInternals;
}

// info 基础 config 工厂
function makeConfig(over: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: 'srv-1',
    name: 'test-server',
    transport: 'stdio',
    command: 'npx',
    args: ['@some/pkg'],
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
}

afterEach(() => {
  const internals = getInternals();
  // info 清理 healthCheck/reconnect 定时器,避免 jest 等待 open handle 不退出
  for (const [, managed] of internals.servers) {
    if (managed.healthCheckTimer) clearInterval(managed.healthCheckTimer);
    if (managed.reconnectTimer) clearTimeout(managed.reconnectTimer);
  }
  internals.servers.clear();
  jest.clearAllMocks();
});

// ============================================================================
// info doConnect 传输选择:stdio / inMemory 必须直连,不得被降级候选覆盖
// ============================================================================
describe('doConnect 传输选择', () => {
  // info 测试用例 1: stdio server 的 getTransportCandidates 返回 null,createTransport 收到原始 config
  it('stdio server 直连:getTransportCandidates 返回 null 且 createTransport 收到原始 transport', async () => {
    const config = makeConfig({ transport: 'stdio' });
    (McpServerStore.getById as jest.Mock).mockResolvedValue(config);
    (getTransportCandidates as jest.Mock).mockReturnValue(null);
    (createTransport as jest.Mock).mockResolvedValue({ __mock: 'transport' });

    const result = await McpClientRuntime.connect('srv-1');

    // info 必须调用 getTransportCandidates(config) 而非硬编码候选
    expect(getTransportCandidates).toHaveBeenCalledWith(config);
    expect(result.status).toBe('connected');
    // info createTransport 收到的 config.transport 必须保持 stdio(不得被覆盖为 sse)
    const call = (createTransport as jest.Mock).mock.calls[0];
    expect(call[0].config.transport).toBe('stdio');
    // info 建连 signal 必须贯穿到传输创建（stdio 建连可取消）
    expect(call[0].signal).toBeInstanceOf(AbortSignal);
  });

  // info 测试用例 2: inMemory 内置 server 直连,createTransport 收到 inMemory
  it('inMemory 内置 server 直连:createTransport 收到 inMemory transport', async () => {
    const config = makeConfig({
      transport: 'inMemory',
      isBuiltin: true,
      builtinId: 'builtin.fetch',
      command: undefined,
    });
    (McpServerStore.getById as jest.Mock).mockResolvedValue(config);
    (getTransportCandidates as jest.Mock).mockReturnValue(null);
    (createTransport as jest.Mock).mockResolvedValue({ __mock: 'inmem' });

    const result = await McpClientRuntime.connectBuiltin('srv-1');

    expect(result.status).toBe('connected');
    const call = (createTransport as jest.Mock).mock.calls[0];
    expect(call[0].config.transport).toBe('inMemory');
    expect(call[0].config.builtinId).toBe('builtin.fetch');
  });

  // info 测试用例 3: sse server 使用 getTransportCandidates 返回的候选列表
  it('sse server 使用 getTransportCandidates 候选 [sse, streamableHttp]', async () => {
    const config = makeConfig({ transport: 'sse', baseUrl: 'http://localhost:8080/sse' });
    (McpServerStore.getById as jest.Mock).mockResolvedValue(config);
    (getTransportCandidates as jest.Mock).mockReturnValue(['sse', 'streamableHttp']);
    (createTransport as jest.Mock).mockResolvedValue({ __mock: 'sse' });

    const result = await McpClientRuntime.connect('srv-1');

    expect(getTransportCandidates).toHaveBeenCalledWith(config);
    expect(result.status).toBe('connected');
  });

  // info 测试用例 4: streamableHttp server 使用候选 [streamableHttp, sse]
  it('streamableHttp server 使用 getTransportCandidates 候选 [streamableHttp, sse]', async () => {
    const config = makeConfig({ transport: 'streamableHttp', baseUrl: 'http://localhost:8080/mcp' });
    (McpServerStore.getById as jest.Mock).mockResolvedValue(config);
    (getTransportCandidates as jest.Mock).mockReturnValue(['streamableHttp', 'sse']);
    (createTransport as jest.Mock).mockResolvedValue({ __mock: 'http' });

    const result = await McpClientRuntime.connect('srv-1');

    expect(getTransportCandidates).toHaveBeenCalledWith(config);
    expect(result.status).toBe('connected');
  });
});

// ============================================================================
// info doConnect 建连失败重试:DNS/socket-open 失败自动进入退避重试
// ============================================================================
describe('doConnect 建连失败重试', () => {
  it('首次连接遇 DNS 解析失败时自动调度重连', async () => {
    const config = makeConfig({
      transport: 'sse',
      baseUrl: 'http://mcp.example.com/sse',
      command: undefined,
    });
    (McpServerStore.getById as jest.Mock).mockResolvedValue(config);
    (getTransportCandidates as jest.Mock).mockReturnValue(null);
    const dnsError = new Error('getaddrinfo ENOTFOUND mcp.example.com') as Error & { code: string };
    dnsError.code = 'ENOTFOUND';
    (createTransport as jest.Mock).mockRejectedValue(dnsError);

    const result = await McpClientRuntime.connect('srv-1');

    expect(result.status).toBe('error');
    const managed = getInternals().servers.get('srv-1');
    // info 建连类失败进入退避队列，网络恢复后可自愈
    expect(managed?.reconnectAttempts).toBe(1);
    expect(managed?.reconnectTimer).not.toBeNull();
  });

  it('首次连接遇鉴权错误时不自动重连', async () => {
    const config = makeConfig({
      transport: 'sse',
      baseUrl: 'http://mcp.example.com/sse',
      command: undefined,
    });
    (McpServerStore.getById as jest.Mock).mockResolvedValue(config);
    (getTransportCandidates as jest.Mock).mockReturnValue(null);
    (createTransport as jest.Mock).mockRejectedValue(new Error('Unauthorized'));

    const result = await McpClientRuntime.connect('srv-1');

    expect(result.status).toBe('error');
    const managed = getInternals().servers.get('srv-1');
    expect(managed?.reconnectAttempts).toBe(0);
    expect(managed?.reconnectTimer).toBeNull();
  });
});
