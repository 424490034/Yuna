/**
 * @jest-environment node
 */
// info 模型列表解析元数据单测：富字段透传 / 缺字段不产生新键 / 协议一致

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { parseModelList } from '../listModels';

describe('parseModelList 发现元数据', () => {
  it('OpenAI 兼容条目透传上下文/输出/能力/单价', () => {
    const result = parseModelList(
      {
        data: [
          {
            id: 'rich-model',
            context_length: 200_000,
            max_completion_tokens: 8_000,
            capabilities: { vision: true, reasoning: true, tools: true },
            pricing: { prompt: 0.000001, completion: 0.000002 },
          },
        ],
      },
      'openai-completions',
    );

    expect(result[0].metadata).toMatchObject({
      contextWindow: 200_000,
      maxOutputTokens: 8_000,
      supportsVision: true,
      supportsReasoning: true,
      supportsTools: true,
      pricing: { inputPerMillion: 1, outputPerMillion: 2 },
    });
  });

  it('缺字段条目维持原形状（不产生 metadata 键）', () => {
    const result = parseModelList({ data: [{ id: 'plain-model' }] }, 'openai-completions');
    expect(result).toEqual([{ id: 'plain-model', name: undefined }]);
    expect('metadata' in result[0]).toBe(false);
  });

  it('Anthropic 格式条目同样解析元数据', () => {
    const result = parseModelList(
      {
        data: [
          {
            id: 'claude-x',
            display_name: 'Claude X',
            max_model_len: 200_000,
            architecture: { input_modalities: ['text', 'image'] },
          },
        ],
      },
      'anthropic-messages',
    );
    expect(result[0]).toMatchObject({
      id: 'claude-x',
      name: 'Claude X',
      metadata: { contextWindow: 200_000, supportsVision: true },
    });
  });

  it('Gemini 格式条目同样解析元数据且非法值被忽略', () => {
    const result = parseModelList(
      {
        models: [
          {
            name: 'models/gemini-x',
            displayName: 'Gemini X',
            context_window: 1_000_000,
            max_output_tokens: -1,
          },
        ],
      },
      'google-gemini',
    );
    expect(result[0].metadata).toEqual({ contextWindow: 1_000_000 });
  });
});
