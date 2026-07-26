/**
 * @jest-environment node
 */
// info healthCheck 单元测试
// info 覆盖 checkProviderHealth、checkApiKey 的成功/失败/超时/认证错误场景

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock listModels 隔离 HTTP 层，专注测试 healthCheck 逻辑
jest.mock('../listModels', () => ({
  listModels: jest.fn(),
}));

import { listModels, type ListModelsConfig, type ModelListItem } from '../listModels';
import {
  checkProviderHealth,
  checkApiKey,
  type ProviderHealthCheckConfig,
} from '../healthCheck';

// info 获取 mock 后的 listModels
const mockedListModels = listModels as jest.MockedFunction<typeof listModels>;

// info 辅助：构建基础 OpenAI 配置
function baseConfig(
  overrides: Partial<ListModelsConfig> = {},
): ListModelsConfig {
  return {
    apiProtocol: 'openai-completions',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-test-key',
    ...overrides,
  };
}

// info 辅助：构建 mock 模型列表
function mockModels(ids: string[]): ModelListItem[] {
  return ids.map((id) => ({ id, name: id }));
}

describe('checkProviderHealth', () => {
  beforeEach(() => {
    mockedListModels.mockReset();
  });

  // info 成功场景
  it('listModels 成功时返回 healthy=true 及模型列表', async () => {
    mockedListModels.mockResolvedValue(mockModels(['gpt-4', 'gpt-3.5-turbo']));

    const result = await checkProviderHealth(baseConfig());

    expect(result.healthy).toBe(true);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.models).toEqual(['gpt-4', 'gpt-3.5-turbo']);
    expect(result.error).toBeUndefined();
  });

  it('listModels 返回空列表时仍为 healthy=true', async () => {
    mockedListModels.mockResolvedValue([]);

    const result = await checkProviderHealth(baseConfig());

    expect(result.healthy).toBe(true);
    expect(result.models).toEqual([]);
  });

  // info 失败场景
  it('listModels 抛错时返回 healthy=false 及错误信息', async () => {
    mockedListModels.mockRejectedValue(new Error('listModels 请求失败: 500'));

    const result = await checkProviderHealth(baseConfig());

    expect(result.healthy).toBe(false);
    expect(result.error).toBe('listModels 请求失败: 500');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('401 认证错误时返回 healthy=false', async () => {
    mockedListModels.mockRejectedValue(new Error('认证失败 (401): Unauthorized'));

    const result = await checkProviderHealth(baseConfig());

    expect(result.healthy).toBe(false);
    expect(result.error).toContain('401');
  });

  // info 超时场景
  it('超时（默认 10s 的自定义短超时）返回 healthy=false 及超时信息', async () => {
    // info 模拟 listModels 永不 resolve
    mockedListModels.mockImplementation(
      () => new Promise<ModelListItem[]>(() => {}),
    );

    const result = await checkProviderHealth(baseConfig(), { timeoutMs: 50 });

    expect(result.healthy).toBe(false);
    expect(result.error).toContain('超时');
    expect(result.error).toContain('50');
  });

  // info model 字段可选
  it('config.model 可选字段被接受', async () => {
    mockedListModels.mockResolvedValue(mockModels(['gpt-4']));

    const config: ProviderHealthCheckConfig = {
      ...baseConfig(),
      model: 'gpt-4',
    };

    const result = await checkProviderHealth(config);

    expect(result.healthy).toBe(true);
  });

  // info abortSignal 透传
  it('listModels 接收到 AbortSignal', async () => {
    mockedListModels.mockResolvedValue(mockModels(['gpt-4']));

    await checkProviderHealth(baseConfig());

    // info 验证 listModels 被调用时传入了第二个参数（AbortSignal）
    const [, signal] = mockedListModels.mock.calls[0];
    expect(signal).toBeInstanceOf(AbortSignal);
  });
});

describe('checkApiKey', () => {
  beforeEach(() => {
    mockedListModels.mockReset();
  });

  // info 有效 Key
  it('listModels 成功时返回 valid=true 及模型列表', async () => {
    mockedListModels.mockResolvedValue(mockModels(['gpt-4', 'gpt-3.5-turbo']));

    const result = await checkApiKey(baseConfig());

    expect(result.valid).toBe(true);
    expect(result.models).toEqual(['gpt-4', 'gpt-3.5-turbo']);
    expect(result.error).toBeUndefined();
  });

  // info 无效 Key（401）
  it('401 认证错误时返回 valid=false 且 error 为 "API Key 无效或权限不足"', async () => {
    mockedListModels.mockRejectedValue(new Error('认证失败 (401): Unauthorized'));

    const result = await checkApiKey(baseConfig());

    expect(result.valid).toBe(false);
    expect(result.error).toBe('API Key 无效或权限不足');
  });

  // info 无效 Key（403）
  it('403 认证错误时返回 valid=false', async () => {
    mockedListModels.mockRejectedValue(new Error('认证失败 (403): Forbidden'));

    const result = await checkApiKey(baseConfig());

    expect(result.valid).toBe(false);
    expect(result.error).toBe('API Key 无效或权限不足');
  });

  // info 非 401/403 的 unauthorized/forbidden 文本
  it('错误信息包含 unauthorized 时识别为认证错误', async () => {
    mockedListModels.mockRejectedValue(new Error('unauthorized access'));

    const result = await checkApiKey(baseConfig());

    expect(result.valid).toBe(false);
    expect(result.error).toBe('API Key 无效或权限不足');
  });

  // info 非认证错误
  it('网络错误（非 401/403）返回 valid=false 及原始错误信息', async () => {
    mockedListModels.mockRejectedValue(new Error('network error: ECONNREFUSED'));

    const result = await checkApiKey(baseConfig());

    expect(result.valid).toBe(false);
    expect(result.error).toBe('network error: ECONNREFUSED');
  });

  it('500 服务器错误返回 valid=false 及原始错误信息', async () => {
    mockedListModels.mockRejectedValue(
      new Error('listModels 请求失败: 500 Internal Server Error'),
    );

    const result = await checkApiKey(baseConfig());

    expect(result.valid).toBe(false);
    expect(result.error).toContain('500');
    expect(result.error).not.toBe('API Key 无效或权限不足');
  });

  // info 超时场景
  it('超时返回 valid=false 及超时信息', async () => {
    mockedListModels.mockImplementation(
      () => new Promise<ModelListItem[]>(() => {}),
    );

    const result = await checkApiKey(baseConfig(), { timeoutMs: 50 });

    expect(result.valid).toBe(false);
    expect(result.error).toContain('超时');
  });

  // info 空模型列表但成功时 Key 仍有效
  it('listModels 返回空列表时 valid=true', async () => {
    mockedListModels.mockResolvedValue([]);

    const result = await checkApiKey(baseConfig());

    expect(result.valid).toBe(true);
    expect(result.models).toEqual([]);
  });
});
