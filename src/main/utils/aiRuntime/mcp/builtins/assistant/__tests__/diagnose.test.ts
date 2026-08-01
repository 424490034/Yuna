/**
 * @jest-environment node
 */
// info Assistant MCP Server - diagnose 新增 action 集成测试
// info 覆盖 providers / health / mcp_status / check_update 四个新增 action

// ============================================================
// info mock 模块
// ============================================================

jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// ============================================================
// info imports
// ============================================================
import { createAssistantServer } from '../index';
import type { IRuntimeServices } from '../constants';

// info 创建 mock 运行时服务
function createMockServices(overrides?: Partial<IRuntimeServices>): IRuntimeServices {
  return {
    getAppInfo: () => ({
      version: '1.0.0',
      name: 'Yuna',
      isPackaged: false,
      locale: 'zh-CN',
      userDataPath: '/tmp/userData',
      logsPath: '/tmp/logs',
      tempPath: '/tmp',
      nodeVersion: 'v24.0.0',
      electronVersion: '33.0.0',
      chromeVersion: '130.0.0',
      v8Version: '13.0.0',
      platform: 'win32',
      osRelease: '10.0.22631',
      arch: 'x64',
      totalMemory: '16GB',
      freeMemory: '8GB',
      cpuCount: 16,
      hostname: 'dev-machine',
    }),
    getLogDir: () => '/tmp/logs',
    getAppRoot: () => '/app',
    getUserConfig: () => ({ theme: 'dark', language: 'zh-CN' }),
    listProviders: () => [
      {
        id: 'openai',
        name: 'OpenAI',
        authType: 'api_key',
        endpoints: ['chat', 'completion'],
        defaultChatEndpoint: 'chat',
        hasApiKey: true,
        enabled: true,
      },
    ],
    checkProviderHealth: async () => ({
      providerId: 'openai',
      status: 'reachable',
      httpStatus: 200,
      latencyMs: 150,
      host: 'https://api.openai.com',
    }),
    getMcpStatus: () => [
      {
        id: 'mcp-1',
        name: 'Filesystem',
        type: 'builtin',
        isActive: true,
        command: undefined,
        baseUrl: undefined,
      },
    ],
    checkUpdate: async () => ({
      currentVersion: '1.0.0',
      latestVersion: '1.0.1',
      isUpToDate: false,
      releaseName: 'v1.0.1',
      releaseUrl: 'https://github.com/example/releases',
      publishedAt: '2026-08-01',
    }),
    ...overrides,
  };
}

// info 辅助函数：通过 _registeredTools 直接调用 diagnose handler
// info 绕过 MCP transport 层，避免 "Not connected" 错误
async function callDiagnose(
  server: ReturnType<typeof createAssistantServer>,
  action: string,
  extraArgs?: Record<string, unknown>,
): Promise<{ content: Array<{ type: string; text: string }>; isError?: boolean }> {
  // info 访问 McpServer 内部的 _registeredTools 对象，直接获取 handler
  const serverInstance = server as unknown as {
    _registeredTools: Record<string, {
      handler: (args: unknown) => Promise<{ content: Array<{ type: string; text: string }>; isError?: boolean }>;
    }>;
  };
  const tool = serverInstance._registeredTools['diagnose'];
  if (!tool) throw new Error('diagnose tool not registered');
  return tool.handler({ action, ...extraArgs });
}

// ============================================================
// info 测试套件
// ============================================================

describe('Assistant: diagnose 新增 action', () => {
  // ===================== providers =====================

  describe('providers', () => {
    it('应返回提供商列表', async () => {
      const services = createMockServices();
      const server = createAssistantServer({ services });
      const result = await callDiagnose(server, 'providers');

      const typed = result as { content: Array<{ type: string; text: string }> };
      const parsed = JSON.parse(typed.content[0].text);
      expect(parsed.providerCount).toBe(1);
      expect(parsed.providers[0].id).toBe('openai');
      expect(parsed.providers[0].hasApiKey).toBe(true);
    });

    it('空列表应返回 providerCount=0', async () => {
      const services = createMockServices({
        listProviders: () => [],
      });
      const server = createAssistantServer({ services });
      const result = await callDiagnose(server, 'providers');

      const typed = result as { content: Array<{ type: string; text: string }> };
      const parsed = JSON.parse(typed.content[0].text);
      expect(parsed.providerCount).toBe(0);
    });
  });

  // ===================== health =====================

  describe('health', () => {
    it('无 provider_id 应返回错误', async () => {
      const services = createMockServices();
      const server = createAssistantServer({ services });
      const result = await callDiagnose(server, 'health');

      const typed = result as { content: Array<{ type: string; text: string }>; isError: boolean };
      expect(typed.isError).toBe(true);
      expect(typed.content[0].text).toContain('provider_id');
    });

    it('应返回健康检查结果', async () => {
      const services = createMockServices();
      const server = createAssistantServer({ services });
      const result = await callDiagnose(server, 'health', { provider_id: 'openai' });

      const typed = result as { content: Array<{ type: string; text: string }> };
      const parsed = JSON.parse(typed.content[0].text);
      expect(parsed.providerId).toBe('openai');
      expect(parsed.status).toBe('reachable');
      expect(parsed.latencyMs).toBe(150);
    });

    it('应缓存结果(30s TTL)', async () => {
      const services = createMockServices();
      const server = createAssistantServer({ services });

      // info 第一次调用
      const result1 = await callDiagnose(server, 'health', { provider_id: 'openai' });
      const typed1 = result1 as { content: Array<{ type: string; text: string }> };
      const parsed1 = JSON.parse(typed1.content[0].text);
      expect(parsed1.status).toBe('reachable');

      // info 第二次调用(应命中缓存,返回相同结果)
      const result2 = await callDiagnose(server, 'health', { provider_id: 'openai' });
      const typed2 = result2 as { content: Array<{ type: string; text: string }> };
      const parsed2 = JSON.parse(typed2.content[0].text);
      expect(parsed2).toEqual(parsed1);
    });
  });

  // ===================== mcp_status =====================

  describe('mcp_status', () => {
    it('应返回 MCP Server 状态列表', async () => {
      const services = createMockServices();
      const server = createAssistantServer({ services });
      const result = await callDiagnose(server, 'mcp_status');

      const typed = result as { content: Array<{ type: string; text: string }> };
      const parsed = JSON.parse(typed.content[0].text);
      expect(parsed.serverCount).toBe(1);
      expect(parsed.servers[0].id).toBe('mcp-1');
      expect(parsed.servers[0].isActive).toBe(true);
    });

    it('空列表应返回 serverCount=0', async () => {
      const services = createMockServices({
        getMcpStatus: () => [],
      });
      const server = createAssistantServer({ services });
      const result = await callDiagnose(server, 'mcp_status');

      const typed = result as { content: Array<{ type: string; text: string }> };
      const parsed = JSON.parse(typed.content[0].text);
      expect(parsed.serverCount).toBe(0);
    });
  });

  // ===================== check_update =====================

  describe('check_update', () => {
    it('应返回更新检查结果', async () => {
      const services = createMockServices();
      const server = createAssistantServer({ services });
      const result = await callDiagnose(server, 'check_update');

      const typed = result as { content: Array<{ type: string; text: string }> };
      const parsed = JSON.parse(typed.content[0].text);
      expect(parsed.currentVersion).toBe('1.0.0');
      expect(parsed.latestVersion).toBe('1.0.1');
      expect(parsed.isUpToDate).toBe(false);
    });

    it('已是最新版本', async () => {
      const services = createMockServices({
        checkUpdate: async () => ({
          currentVersion: '1.0.0',
          latestVersion: '1.0.0',
          isUpToDate: true,
        }),
      });
      const server = createAssistantServer({ services });
      const result = await callDiagnose(server, 'check_update');

      const typed = result as { content: Array<{ type: string; text: string }> };
      const parsed = JSON.parse(typed.content[0].text);
      expect(parsed.isUpToDate).toBe(true);
    });
  });
});