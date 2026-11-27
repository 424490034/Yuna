/**
 * @jest-environment node
 */
// info McpClientRuntime 403 insufficient_scope step-up 测试：成功重试一次 / 失败透传 403 / 非 scope 不触发

jest.mock('../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('../ServerLogBuffer', () => ({
  mcpServerLogBuffer: {
    append: jest.fn(),
    get: jest.fn().mockReturnValue([]),
    clearAll: jest.fn(),
  },
}));

jest.mock('../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: {
    getById: jest.fn().mockResolvedValue(null),
    getAll: jest.fn().mockResolvedValue([]),
    updateConfig: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../transport/index', () => ({
  createTransport: jest.fn().mockRejectedValue(new Error('test-mock')),
}));

import { McpClientRuntime } from '../McpClientRuntime';
import type { McpTool } from '../types';

interface MockClient {
  callTool: jest.Mock;
}

interface RuntimeInternals {
  servers: Map<string, {
    config: {
      id: string;
      name: string;
      isBuiltin?: boolean;
      isTrusted?: boolean;
      transport?: string;
      baseUrl?: string;
    };
    client: MockClient | null;
    status: string;
    tools: McpTool[];
    reconnectAttempts: number;
    reconnectTimer: ReturnType<typeof setTimeout> | null;
    healthCheckTimer: ReturnType<typeof setInterval> | null;
    resources: unknown[];
    prompts: unknown[];
    lastError: string | null;
    version: string | null;
  }>;
  stepUpReauthorize: (
    serverId: string,
    challenge: unknown,
    signal?: AbortSignal,
  ) => Promise<boolean>;
  reconnectForAuthRefresh: (
    serverId: string,
    status: number | undefined,
    signal?: AbortSignal,
  ) => Promise<boolean>;
  activeToolCalls: Map<string, AbortController>;
}

function getInternals(): RuntimeInternals {
  return McpClientRuntime as unknown as RuntimeInternals;
}

function injectRemoteServer(serverId: string, client: MockClient): void {
  getInternals().servers.set(serverId, {
    config: {
      id: serverId,
      name: `test-${serverId}`,
      isBuiltin: false,
      isTrusted: true,
      transport: 'streamableHttp',
      baseUrl: 'https://api.example.com/mcp',
    },
    client,
    status: 'connected',
    tools: [],
    reconnectAttempts: 0,
    reconnectTimer: null,
    healthCheckTimer: null,
    resources: [],
    prompts: [],
    lastError: null,
    version: null,
  });
}

function makeClient(callTool: jest.Mock): MockClient {
  return { callTool };
}

afterEach(() => {
  const internals = getInternals();
  internals.servers.clear();
  internals.activeToolCalls.clear();
  jest.restoreAllMocks();
});

describe('403 insufficient_scope step-up', () => {
  it('transport 错误触发 step-up，成功后重试恰一次', async () => {
    const failing = makeClient(
      jest.fn().mockRejectedValue(
        new Error(
          'Error POSTing to endpoint (HTTP 403): [WWW-Authenticate: Bearer error="insufficient_scope", scope="files:write"]',
        ),
      ),
    );
    injectRemoteServer('srv-stepup-ok', failing);
    const retryClient = makeClient(jest.fn().mockResolvedValue({ content: [], isError: false }));
    const internals = getInternals();
    const stepUpSpy = jest
      .spyOn(internals, 'stepUpReauthorize')
      .mockImplementation(async () => {
        const managed = internals.servers.get('srv-stepup-ok');
        if (managed) managed.client = retryClient;
        return true;
      });

    const result = await McpClientRuntime.callTool('srv-stepup-ok', 'write_file', {});

    expect(stepUpSpy).toHaveBeenCalledTimes(1);
    expect(failing.callTool).toHaveBeenCalledTimes(1);
    expect(retryClient.callTool).toHaveBeenCalledTimes(1);
    expect(result.isError).toBe(false);
  });

  it('step-up 失败时原样透传 403，不重试', async () => {
    const original = new Error(
      'Error POSTing to endpoint (HTTP 403): [WWW-Authenticate: Bearer error="insufficient_scope"]',
    );
    const failing = makeClient(jest.fn().mockRejectedValue(original));
    injectRemoteServer('srv-stepup-fail', failing);
    const internals = getInternals();
    jest.spyOn(internals, 'stepUpReauthorize').mockResolvedValue(false);

    await expect(McpClientRuntime.callTool('srv-stepup-fail', 'write_file', {})).rejects.toThrow(
      'insufficient_scope',
    );
    expect(failing.callTool).toHaveBeenCalledTimes(1);
  });

  it('重试仍失败时透传原始 403', async () => {
    const original = new Error(
      'HTTP 403 [WWW-Authenticate: Bearer error="insufficient_scope"]',
    );
    const failing = makeClient(jest.fn().mockRejectedValue(original));
    injectRemoteServer('srv-stepup-retry-fail', failing);
    const retryClient = makeClient(jest.fn().mockRejectedValue(new Error('still forbidden')));
    const internals = getInternals();
    jest.spyOn(internals, 'stepUpReauthorize').mockImplementation(async () => {
      const managed = internals.servers.get('srv-stepup-retry-fail');
      if (managed) managed.client = retryClient;
      return true;
    });

    await expect(
      McpClientRuntime.callTool('srv-stepup-retry-fail', 'write_file', {}),
    ).rejects.toThrow('insufficient_scope');
    expect(retryClient.callTool).toHaveBeenCalledTimes(1);
  });

  it('非 insufficient_scope 的 403 走链路凭据刷新，不触发 step-up', async () => {
    const failing = makeClient(jest.fn().mockRejectedValue(new Error('HTTP 403 Forbidden')));
    injectRemoteServer('srv-403-other', failing);
    const retryClient = makeClient(
      jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'ok' }], isError: false }),
    );
    const internals = getInternals();
    const stepUpSpy = jest.spyOn(internals, 'stepUpReauthorize');
    const refreshSpy = jest
      .spyOn(internals, 'reconnectForAuthRefresh')
      .mockImplementation(async () => {
        const managed = internals.servers.get('srv-403-other');
        if (managed) managed.client = retryClient;
        return true;
      });

    await McpClientRuntime.callTool('srv-403-other', 'write_file', {});

    expect(stepUpSpy).not.toHaveBeenCalled();
    expect(refreshSpy).toHaveBeenCalledTimes(1);
    expect(retryClient.callTool).toHaveBeenCalledTimes(1);
  });
});

describe('工具结果 _meta challenge step-up', () => {
  it('insufficient_scope 结果触发 step-up 并重试一次', async () => {
    const firstClient = makeClient(
      jest.fn().mockResolvedValue({
        isError: true,
        content: [{ type: 'text', text: 'insufficient scope' }],
        _meta: {
          'mcp/www_authenticate': [
            'Bearer error="insufficient_scope", scope="files:write"',
          ],
        },
      }),
    );
    injectRemoteServer('srv-result-stepup', firstClient);
    const retryClient = makeClient(
      jest.fn().mockResolvedValue({ content: [{ type: 'text', text: 'done' }], isError: false }),
    );
    const internals = getInternals();
    const stepUpSpy = jest
      .spyOn(internals, 'stepUpReauthorize')
      .mockImplementation(async () => {
        const managed = internals.servers.get('srv-result-stepup');
        if (managed) managed.client = retryClient;
        return true;
      });

    const result = await McpClientRuntime.callTool('srv-result-stepup', 'write_file', {});

    expect(stepUpSpy).toHaveBeenCalledTimes(1);
    expect(retryClient.callTool).toHaveBeenCalledTimes(1);
    expect(result.isError).toBe(false);
  });

  it('step-up 取消时保留原始 403 结果不重试', async () => {
    const original = {
      isError: true,
      content: [{ type: 'text', text: 'insufficient scope' }],
      _meta: {
        'mcp/www_authenticate': ['Bearer error="insufficient_scope"'],
      },
    };
    const firstClient = makeClient(jest.fn().mockResolvedValue(original));
    injectRemoteServer('srv-result-cancel', firstClient);
    const internals = getInternals();
    jest.spyOn(internals, 'stepUpReauthorize').mockResolvedValue(false);

    const result = await McpClientRuntime.callTool('srv-result-cancel', 'write_file', {});

    expect(result.isError).toBe(true);
    expect(firstClient.callTool).toHaveBeenCalledTimes(1);
  });
});
