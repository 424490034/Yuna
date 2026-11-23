/**
 * @jest-environment node
 */
// info Responses 正常流式路径不得每次 stringify 全量 tools（仅保留轻量数量日志）：回归每轮 CPU 开销
import type {
  LanguageModelV3CallOptions,
  LanguageModelV3StreamPart,
} from '@ai-sdk/provider';

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../../observability', () => ({
  customFetch: jest.fn(),
  isTracePreferenceEnabled: () => false,
  createHttpTraceFetch: (baseFetch: unknown) => baseFetch,
}));

import { createOpenAIResponsesLanguageModel } from '../nativeResponsesLanguageModel';
import { customFetch } from '../../observability';

// info Responses 流式响应夹具（创建 → 文本增量 → 完成）
const SSE_BODY = [
  'data: {"type":"response.created","response":{"id":"resp_1","model":"gpt-5"}}',
  '',
  'data: {"type":"response.output_text.delta","delta":"hi"}',
  '',
  'data: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":1,"output_tokens":1}}}',
  '',
  'data: [DONE]',
  '',
  '',
].join('\n');

// info 构造带工具的调用选项（工具 schema 含唯一标记，便于识别被 stringify 的对象）
function buildOptions(): LanguageModelV3CallOptions {
  return {
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    tools: [
      {
        type: 'function',
        name: 'read',
        description: '读取文件',
        inputSchema: {
          type: 'object',
          properties: { path: { type: 'string', description: 'MARKER_TOOL_SCHEMA' } },
        },
      },
    ],
  };
}

describe('Responses doStream（正常路径无 tools stringify 日志）', () => {
  const fetchMock = customFetch as unknown as jest.Mock;

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(
      async () =>
        new Response(SSE_BODY, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        }),
    );
  });

  it('正常流式消费期间不对 tools 数组执行 JSON.stringify', async () => {
    const model = createOpenAIResponsesLanguageModel({
      modelId: 'gpt-5',
      apiKey: 'key-a',
      baseUrl: 'https://api.openai.com/v1',
      provider: 'openai',
    });

    const stringifySpy = jest.spyOn(JSON, 'stringify');
    try {
      const result = await model.doStream(buildOptions());
      const parts: LanguageModelV3StreamPart[] = [];
      for await (const part of result.stream) {
        parts.push(part);
      }
      expect(parts.some((part) => part.type === 'text-delta')).toBe(true);

      // info 旧实现会 JSON.stringify(body.tools) 打日志；此处确认再无以数组为入参的序列化
      const arrayArgCalls = stringifySpy.mock.calls.filter(([value]) => Array.isArray(value));
      expect(arrayArgCalls).toHaveLength(0);
    } finally {
      stringifySpy.mockRestore();
    }
  });
});
