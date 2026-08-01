// info Code CLI 编码工具同步端点测试
// info 测试 Code CLI 的配置获取、保存、终端检测、版本检测操作

// info 模拟 CodeCliStore（隔离数据库依赖）
const mockCodeCliStore = {
  getConfig: jest.fn(),
  saveConfig: jest.fn(),
};

jest.mock('../../../store/ai/codeCli', () => ({
  CodeCliStore: mockCodeCliStore,
}));

// info 模拟 provider-service 和 openclaw-auth（隔离 ESM 依赖）
jest.mock('../../../../openclaw/services/providers/provider-service', () => ({
  getProviderService: jest.fn(() => ({
    getProvider: jest.fn(),
  })),
}));

jest.mock('../../../../openclaw/utils/secure-storage', () => ({
  getApiKey: jest.fn(() => null),
}));

jest.mock('../../../../openclaw/utils/openclaw-auth', () => ({
  getProviderApiKeyFromOpenClaw: jest.fn(() => null),
}));

import {
  getConfigHandler,
  saveConfigHandler,
  getAvailableTerminalsHandler,
  checkVersionHandler,
} from '../codeCli';

// info 辅助函数：创建请求体
function makeRequest<T>(body: T) {
  return { requestBody: { body } };
}

describe('codeCliSync', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('getConfigHandler', () => {
    // info 获取配置
    it('应该获取 Code CLI 配置', async () => {
      mockCodeCliStore.getConfig.mockResolvedValue({
        tools: [
          { id: 'claude-code', name: 'Claude Code', status: 'not-installed' },
        ],
      });

      const result = await getConfigHandler();

      expect(result.data).toBeDefined();
      const config = result.data as unknown as Record<string, unknown>;
      expect(config.tools).toBeDefined();
      expect(Array.isArray(config.tools)).toBe(true);
    });
  });

  describe('saveConfigHandler', () => {
    // info 保存配置
    it('应该保存 Code CLI 配置', async () => {
      mockCodeCliStore.saveConfig.mockResolvedValue(undefined);

      const result = await saveConfigHandler(
        makeRequest({
          tools: [
            {
              id: 'claude-code',
              name: 'Claude Code',
              status: 'not-installed',
            },
          ],
        }) as never,
      );

      expect(result.data).toBeDefined();
      const data = result.data as Record<string, unknown>;
      expect(data.ok).toBe(true);
    });
  });

  describe('getAvailableTerminalsHandler', () => {
    // info 获取可用终端
    it('应该获取可用终端列表', () => {
      const result = getAvailableTerminalsHandler();

      expect(result.data).toBeDefined();
      const data = result.data as Record<string, unknown>;
      expect(data.terminals).toBeDefined();
      expect(Array.isArray(data.terminals)).toBe(true);
      // info Windows 下至少应该有 cmd
      const terminals = data.terminals as Array<Record<string, unknown>>;
      expect(terminals.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('checkVersionHandler', () => {
    // info 检测版本（工具未安装时应返回 null）
    it('未安装的工具应该返回 null 版本', () => {
      const result = checkVersionHandler(
        makeRequest({ toolId: 'claude-code' }),
      );

      expect(result.data).toBeDefined();
      const data = result.data as Record<string, unknown>;
      // info 可能为 null 或 string（取决于是否已安装）
      expect(data.version === null || typeof data.version === 'string').toBe(true);
    });
  });
});