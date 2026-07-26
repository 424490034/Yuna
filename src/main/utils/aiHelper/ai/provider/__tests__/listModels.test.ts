/**
 * @jest-environment node
 */
// info listModels 单元测试
// info 覆盖 parseModelList 纯函数、listModels 集成（mock fetch）、错误处理

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  listModels,
  parseModelList,
  type ListModelsConfig,
} from '../listModels';

// info 辅助：创建 mock fetch 返回值（成功 JSON 响应）
function createJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    headers: { 'Content-Type': 'application/json' },
  });
}

// info 辅助：创建 mock fetch 返回值（错误文本响应）
function createTextResponse(
  text: string,
  status: number,
  statusText: string,
): Response {
  return new Response(text, {
    status,
    statusText,
    headers: { 'Content-Type': 'text/plain' },
  });
}

// info 辅助：构建基础 OpenAI 配置
function openaiConfig(overrides: Partial<ListModelsConfig> = {}): ListModelsConfig {
  return {
    apiProtocol: 'openai-completions',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-test-key',
    ...overrides,
  };
}

// info 辅助：构建基础 Anthropic 配置
function anthropicConfig(
  overrides: Partial<ListModelsConfig> = {},
): ListModelsConfig {
  return {
    apiProtocol: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com/v1',
    apiKey: 'sk-ant-test',
    ...overrides,
  };
}

// info 辅助：构建基础 Gemini 配置
function geminiConfig(overrides: Partial<ListModelsConfig> = {}): ListModelsConfig {
  return {
    apiProtocol: 'google-gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKey: 'AIza-test-key',
    ...overrides,
  };
}

describe('parseModelList', () => {
  // info OpenAI 格式解析
  describe('OpenAI 格式', () => {
    it('正确解析 { data: [{ id, name }] } 结构', () => {
      const raw = {
        data: [
          { id: 'gpt-4', name: 'GPT-4', owned_by: 'openai' },
          { id: 'gpt-3.5-turbo', owned_by: 'openai' },
        ],
      };

      const result = parseModelList(raw, 'openai-completions');

      expect(result).toEqual([
        { id: 'gpt-4', name: 'GPT-4' },
        { id: 'gpt-3.5-turbo', name: undefined },
      ]);
    });

    it('openai-responses 协议同样使用 OpenAI 格式', () => {
      const raw = { data: [{ id: 'o1-preview' }] };

      const result = parseModelList(raw, 'openai-responses');

      expect(result).toEqual([{ id: 'o1-preview', name: undefined }]);
    });

    it('过滤掉缺少 id 的条目', () => {
      const raw = {
        data: [
          { id: 'valid-model' },
          { name: 'no-id' },
          { id: 'another-valid' },
        ],
      };

      const result = parseModelList(raw, 'openai-completions');

      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('valid-model');
      expect(result[1].id).toBe('another-valid');
    });
  });

  // info Anthropic 格式解析
  describe('Anthropic 格式', () => {
    it('正确解析 { data: [{ id, display_name }] } 结构', () => {
      const raw = {
        data: [
          { id: 'claude-3-opus', display_name: 'Claude 3 Opus' },
          { id: 'claude-3-sonnet', display_name: 'Claude 3 Sonnet' },
        ],
      };

      const result = parseModelList(raw, 'anthropic-messages');

      expect(result).toEqual([
        { id: 'claude-3-opus', name: 'Claude 3 Opus' },
        { id: 'claude-3-sonnet', name: 'Claude 3 Sonnet' },
      ]);
    });

    it('display_name 缺失时回退到 id 作为 name', () => {
      const raw = { data: [{ id: 'claude-3-haiku' }] };

      const result = parseModelList(raw, 'anthropic-messages');

      expect(result).toEqual([
        { id: 'claude-3-haiku', name: 'claude-3-haiku' },
      ]);
    });
  });

  // info Gemini 格式解析
  describe('Gemini 格式', () => {
    it('正确解析 { models: [{ name, displayName }] } 结构', () => {
      const raw = {
        models: [
          {
            name: 'models/gemini-2.0-flash',
            displayName: 'Gemini 2.0 Flash',
          },
          {
            name: 'models/gemini-1.5-pro',
            displayName: 'Gemini 1.5 Pro',
          },
        ],
      };

      const result = parseModelList(raw, 'google-gemini');

      expect(result).toEqual([
        { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
        { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro' },
      ]);
    });

    it('去掉 "models/" 前缀作为 id', () => {
      const raw = {
        models: [{ name: 'models/gemini-pro' }],
      };

      const result = parseModelList(raw, 'google-gemini');

      expect(result[0].id).toBe('gemini-pro');
    });

    it('name 不含 "models/" 前缀时直接作为 id', () => {
      const raw = {
        models: [{ name: 'custom-model' }],
      };

      const result = parseModelList(raw, 'google-gemini');

      expect(result[0].id).toBe('custom-model');
    });

    it('displayName 缺失时回退到 id 作为 name', () => {
      const raw = {
        models: [{ name: 'models/gemini-pro' }],
      };

      const result = parseModelList(raw, 'google-gemini');

      expect(result[0].name).toBe('gemini-pro');
    });
  });

  // info 无效输入处理
  describe('无效输入处理', () => {
    it('null 输入返回空数组', () => {
      expect(parseModelList(null, 'openai-completions')).toEqual([]);
    });

    it('非对象输入返回空数组', () => {
      expect(parseModelList('string', 'openai-completions')).toEqual([]);
      expect(parseModelList(42, 'openai-completions')).toEqual([]);
      expect(parseModelList(undefined, 'openai-completions')).toEqual([]);
    });

    it('data 字段非数组返回空数组', () => {
      expect(parseModelList({ data: 'not-array' }, 'openai-completions')).toEqual([]);
    });

    it('models 字段非数组返回空数组', () => {
      expect(parseModelList({ models: null }, 'google-gemini')).toEqual([]);
    });

    it('data 数组中含非对象条目时过滤掉', () => {
      const raw = {
        data: [{ id: 'valid' }, null, 'string', 42, { id: 'also-valid' }],
      };

      const result = parseModelList(raw, 'openai-completions');

      expect(result).toHaveLength(2);
    });
  });
});

describe('listModels', () => {
  const fetchSpy = jest.spyOn(global, 'fetch');

  beforeEach(() => {
    fetchSpy.mockReset();
  });

  afterAll(() => {
    fetchSpy.mockRestore();
  });

  // info OpenAI 协议
  describe('OpenAI 兼容协议', () => {
    it('成功拉取模型列表', async () => {
      fetchSpy.mockResolvedValue(
        createJsonResponse({
          data: [
            { id: 'gpt-4', name: 'GPT-4' },
            { id: 'gpt-3.5-turbo' },
          ],
        }),
      );

      const models = await listModels(openaiConfig());

      expect(models).toEqual([
        { id: 'gpt-4', name: 'GPT-4' },
        { id: 'gpt-3.5-turbo', name: undefined },
      ]);
    });

    it('请求 URL 为 ${baseUrl}/models', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels(openaiConfig({ baseUrl: 'https://api.openai.com/v1' }));

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url] = fetchSpy.mock.calls[0];
      expect(url).toBe('https://api.openai.com/v1/models');
    });

    it('请求头包含 Authorization: Bearer ${apiKey}', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels(openaiConfig({ apiKey: 'sk-test-123' }));

      const [, options] = fetchSpy.mock.calls[0];
      const headers = (options as RequestInit).headers as Record<string, string>;
      expect(headers['Authorization']).toBe('Bearer sk-test-123');
    });

    it('baseUrl 末尾斜杠被移除', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels(openaiConfig({ baseUrl: 'https://api.openai.com/v1/' }));

      const [url] = fetchSpy.mock.calls[0];
      expect(url).toBe('https://api.openai.com/v1/models');
    });

    it('使用 GET 方法', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels(openaiConfig());

      const [, options] = fetchSpy.mock.calls[0];
      expect((options as RequestInit).method).toBe('GET');
    });
  });

  // info openai-responses 协议
  describe('openai-responses 协议', () => {
    it('请求 URL 同样为 ${baseUrl}/models', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels({
        apiProtocol: 'openai-responses',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-test',
      });

      const [url] = fetchSpy.mock.calls[0];
      expect(url).toBe('https://api.openai.com/v1/models');
    });
  });

  // info Anthropic 协议
  describe('Anthropic 协议', () => {
    it('请求 URL 为 ${baseUrl}/models', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels(anthropicConfig());

      const [url] = fetchSpy.mock.calls[0];
      expect(url).toBe('https://api.anthropic.com/v1/models');
    });

    it('请求头包含 x-api-key 和 anthropic-version', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels(anthropicConfig({ apiKey: 'sk-ant-key' }));

      const [, options] = fetchSpy.mock.calls[0];
      const headers = (options as RequestInit).headers as Record<string, string>;
      expect(headers['x-api-key']).toBe('sk-ant-key');
      expect(headers['anthropic-version']).toBe('2023-06-01');
      // info Anthropic 不应携带 Bearer
      expect(headers['Authorization']).toBeUndefined();
    });

    it('成功解析 display_name 为 name', async () => {
      fetchSpy.mockResolvedValue(
        createJsonResponse({
          data: [
            { id: 'claude-3-opus', display_name: 'Claude 3 Opus' },
          ],
        }),
      );

      const models = await listModels(anthropicConfig());

      expect(models).toEqual([
        { id: 'claude-3-opus', name: 'Claude 3 Opus' },
      ]);
    });
  });

  // info Gemini 协议
  describe('Gemini 协议', () => {
    it('请求 URL 包含 ?key=${apiKey} 查询参数', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ models: [] }));

      await listModels(geminiConfig({ apiKey: 'AIza-test-key' }));

      const [url] = fetchSpy.mock.calls[0];
      expect(url).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models?key=AIza-test-key',
      );
    });

    it('apiKey 为空时 URL 仍包含空 key 参数', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ models: [] }));

      await listModels({
        apiProtocol: 'google-gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: '',
      });

      const [url] = fetchSpy.mock.calls[0];
      expect(url).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models?key=',
      );
    });

    it('apiKey 中特殊字符被 encodeURIComponent 编码', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ models: [] }));

      await listModels({
        apiProtocol: 'google-gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: 'key with spaces&special',
      });

      const [url] = fetchSpy.mock.calls[0];
      expect(url).toContain('key%20with%20spaces%26special');
    });

    it('请求头不包含 Authorization Bearer', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ models: [] }));

      await listModels(geminiConfig({ apiKey: 'AIza-key' }));

      const [, options] = fetchSpy.mock.calls[0];
      const headers = (options as RequestInit).headers as Record<string, string>;
      expect(headers['Authorization']).toBeUndefined();
      expect(headers['x-api-key']).toBeUndefined();
    });

    it('成功解析 models 列表并去掉 "models/" 前缀', async () => {
      fetchSpy.mockResolvedValue(
        createJsonResponse({
          models: [
            {
              name: 'models/gemini-2.0-flash',
              displayName: 'Gemini 2.0 Flash',
            },
          ],
        }),
      );

      const models = await listModels(geminiConfig());

      expect(models).toEqual([
        { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
      ]);
    });
  });

  // info 默认 baseUrl 回退
  describe('默认 baseUrl 回退', () => {
    it('OpenAI 协议未指定 baseUrl 时使用默认值', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels({
        apiProtocol: 'openai-completions',
        apiKey: 'sk-test',
      });

      const [url] = fetchSpy.mock.calls[0];
      expect(url).toBe('https://api.openai.com/v1/models');
    });

    it('Anthropic 协议未指定 baseUrl 时使用默认值', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels({
        apiProtocol: 'anthropic-messages',
        apiKey: 'sk-ant',
      });

      const [url] = fetchSpy.mock.calls[0];
      expect(url).toBe('https://api.anthropic.com/v1/models');
    });

    it('Gemini 协议未指定 baseUrl 时使用默认值', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ models: [] }));

      await listModels({
        apiProtocol: 'google-gemini',
        apiKey: 'AIza-key',
      });

      const [url] = fetchSpy.mock.calls[0];
      expect(url).toBe(
        'https://generativelanguage.googleapis.com/v1beta/models?key=AIza-key',
      );
    });
  });

  // info 自定义请求头
  describe('自定义请求头', () => {
    it('合并自定义 headers', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels(
        openaiConfig({ headers: { 'X-Custom': 'value' } }),
      );

      const [, options] = fetchSpy.mock.calls[0];
      const headers = (options as RequestInit).headers as Record<string, string>;
      expect(headers['X-Custom']).toBe('value');
      expect(headers['Content-Type']).toBe('application/json');
      expect(headers['Authorization']).toBe('Bearer sk-test-key');
    });
  });

  // info 错误处理
  describe('错误处理', () => {
    it('401 认证错误抛出包含认证信息的 Error', async () => {
      fetchSpy.mockResolvedValue(
        createTextResponse('Unauthorized', 401, 'Unauthorized'),
      );

      await expect(listModels(openaiConfig())).rejects.toThrow(
        /认证失败.*401/,
      );
    });

    it('403 认证错误抛出包含认证信息的 Error', async () => {
      fetchSpy.mockResolvedValue(
        createTextResponse('Forbidden', 403, 'Forbidden'),
      );

      await expect(listModels(openaiConfig())).rejects.toThrow(
        /认证失败.*403/,
      );
    });

    it('500 服务器错误抛出包含状态码的 Error', async () => {
      fetchSpy.mockResolvedValue(
        createTextResponse('Internal Server Error', 500, 'Internal Server Error'),
      );

      await expect(listModels(openaiConfig())).rejects.toThrow(
        /listModels 请求失败: 500/,
      );
    });

    it('网络错误（fetch reject）被捕获并重新抛出', async () => {
      fetchSpy.mockRejectedValue(new Error('network error: ECONNREFUSED'));

      await expect(listModels(openaiConfig())).rejects.toThrow(
        'network error: ECONNREFUSED',
      );
    });

    it('JSON 解析错误抛出包含解析失败信息的 Error', async () => {
      // info 返回非法 JSON 文本
      fetchSpy.mockResolvedValue(
        new Response('not-json{', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      await expect(listModels(openaiConfig())).rejects.toThrow(
        /响应 JSON 解析失败/,
      );
    });

    it('vendorId 用于日志区分', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      await listModels(openaiConfig({ vendorId: 'deepseek' }));

      // info 仅验证不抛错即表明 vendorId 被接受
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  // info abortSignal 透传
  describe('abortSignal 透传', () => {
    it('abortSignal 传递给 fetch', async () => {
      fetchSpy.mockResolvedValue(createJsonResponse({ data: [] }));

      const controller = new AbortController();
      await listModels(openaiConfig(), controller.signal);

      const [, options] = fetchSpy.mock.calls[0];
      expect((options as RequestInit).signal).toBe(controller.signal);
    });
  });
});
