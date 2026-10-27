/**
 * @jest-environment node
 */
// info McpClientRuntime 连接状态事件（onStatusChanged / setStatus 单一出口）TDD 测试
// info 覆盖:状态变化推送 {serverId,state,toolCount,error} / 同态重复赋值不重发 / 取消订阅生效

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

// info mock transport:直连语义（测试聚焦状态事件，不关心降级）
jest.mock('../transport/index', () => ({
  createTransport: jest.fn(),
  getTransportCandidates: jest.fn().mockReturnValue(null),
  isTransportFallbackError: jest.fn().mockReturnValue(false),
  runTransportFallback: jest.fn(async (_c: unknown, attempt: (t: string | undefined) => Promise<unknown>) =>
    attempt(undefined),
  ),
}));

import { McpClientRuntime } from '../McpClientRuntime';
import { createTransport } from '../transport/index';
import { McpServerStore } from '../../../nodeServer/store/ai/mcp';
import type { McpServerConfig, McpStatusEvent } from '../types';

// info 类型桥接（仅清理所需字段）
interface Internals {
  servers: Map<string, { status: string; healthCheckTimer: ReturnType<typeof setInterval> | null; reconnectTimer: ReturnType<typeof setTimeout> | null }>;
}

function internals(): Internals {
  return McpClientRuntime as unknown as Internals;
}

// info 基础 config 工厂（stdio 已信任，避免 pending-trust 分支）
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
  for (const [, managed] of internals().servers) {
    if (managed.healthCheckTimer) clearInterval(managed.healthCheckTimer);
    if (managed.reconnectTimer) clearTimeout(managed.reconnectTimer);
  }
  internals().servers.clear();
  jest.clearAllMocks();
});

describe('onStatusChanged 连接状态事件', () => {
  it('连接成功推送 connecting → connected（携带 toolCount）', async () => {
    const config = makeConfig();
    (McpServerStore.getById as jest.Mock).mockResolvedValue(config);
    (createTransport as jest.Mock).mockResolvedValue({ __mock: 't' });

    const events: McpStatusEvent[] = [];
    const off = McpClientRuntime.onStatusChanged((e) => events.push(e));
    try {
      await McpClientRuntime.connect('srv-1');
    } finally {
      off();
    }

    // info 至少经历 connecting（disconnected→connecting）与 connected（connecting→connected）
    const states = events.map((e) => e.state);
    expect(states).toContain('connecting');
    expect(states).toContain('connected');
    // info 所有事件 serverId 一致；connected 事件携带 toolCount（本例 0 个工具）
    for (const e of events) {
      expect(e.serverId).toBe('srv-1');
      expect(typeof e.toolCount).toBe('number');
    }
    const connected = events.find((e) => e.state === 'connected');
    expect(connected).toBeDefined();
    expect(connected?.toolCount).toBe(0);
    // info 成功路径不携带 error
    expect(connected && 'error' in connected).toBe(false);
  });

  it('连接失败推送 error 事件并携带 error 文案', async () => {
    const config = makeConfig();
    (McpServerStore.getById as jest.Mock).mockResolvedValue(config);
    // info 让 transport 创建即抛错
    (createTransport as jest.Mock).mockRejectedValue(new Error('连接被拒'));

    const events: McpStatusEvent[] = [];
    const off = McpClientRuntime.onStatusChanged((e) => events.push(e));
    try {
      await McpClientRuntime.connect('srv-1');
    } finally {
      off();
    }

    const errEvent = events.find((e) => e.state === 'error');
    expect(errEvent).toBeDefined();
    expect(errEvent?.error).toBe('连接被拒');
    expect(errEvent?.serverId).toBe('srv-1');
  });

  it('取消订阅后不再收到事件', async () => {
    const config = makeConfig();
    (McpServerStore.getById as jest.Mock).mockResolvedValue(config);
    (createTransport as jest.Mock).mockResolvedValue({ __mock: 't' });

    const events: McpStatusEvent[] = [];
    const off = McpClientRuntime.onStatusChanged((e) => events.push(e));
    off(); // info 立即取消订阅
    await McpClientRuntime.connect('srv-1');

    expect(events).toHaveLength(0);
  });

  it('同态重复赋值不重发事件（disconnect 对已 disconnected 不再推送）', async () => {
    const config = makeConfig();
    (McpServerStore.getById as jest.Mock).mockResolvedValue(config);
    (createTransport as jest.Mock).mockResolvedValue({ __mock: 't' });

    await McpClientRuntime.connect('srv-1');

    const events: McpStatusEvent[] = [];
    const off = McpClientRuntime.onStatusChanged((e) => events.push(e));
    try {
      // info 第一次 disconnect：connected→disconnected（发一次）
      await McpClientRuntime.disconnect('srv-1');
      const afterFirst = events.filter((e) => e.state === 'disconnected').length;
      expect(afterFirst).toBe(1);
      // info 第二次 disconnect：disconnected→disconnected（同态，不重发）
      await McpClientRuntime.disconnect('srv-1');
      const afterSecond = events.filter((e) => e.state === 'disconnected').length;
      expect(afterSecond).toBe(1);
    } finally {
      off();
    }
  });
});
