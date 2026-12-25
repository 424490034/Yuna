/**
 * IDE 云端模型运行时测试：精确引用、旧前缀拒绝与工具调用形状回传。
 */
import type { generateText, streamText } from 'ai';
import type { createLanguageModel } from '../../aiRuntime/core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../aiRuntime/core/types';
import { decodeIdeCloudModelKey, encodeIdeCloudModelKey } from '../../../../shared/localLlm/cloud';
import { IdeCloudModelRuntime } from '../ideCloudModelRuntime';
import type { IdeCloudModelRuntimeDeps } from '../ideCloudModelRuntime';

// 测试用最小运行时配置
const CONFIG = {} as AIAssistantRuntimeConfig;

// 构造带假 AI 实现的运行时
function makeRuntime(overrides: {
  resolve?: IdeCloudModelRuntimeDeps['resolveConfig'];
  generate?: typeof generateText;
} = {}): {
  runtime: IdeCloudModelRuntime;
  generate: jest.Mock;
  createModel: jest.Mock;
} {
  const generate = jest.fn(async () => ({
    text: '你好',
    toolCalls: [{ toolCallId: 'call-1', toolName: 'lookup', input: { q: 'x' } }],
    finishReason: 'tool-calls',
  }));
  const createModel = jest.fn((_config: AIAssistantRuntimeConfig) => ({ model: 'fake' }));
  const runtime = new IdeCloudModelRuntime({
    resolveConfig:
      overrides.resolve ??
      (() => ({
        ok: true,
        config: CONFIG,
      })),
    generate: (overrides.generate ??
      (generate as unknown as typeof generateText)) as typeof generateText,
    stream: jest.fn() as unknown as typeof streamText,
    createModel: createModel as unknown as typeof createLanguageModel,
  });
  return { runtime, generate, createModel };
}

describe('IdeCloudModelRuntime', () => {
  it('拒绝旧 OpenRouter 模型引用且不调用模型', async () => {
    const { runtime, generate } = makeRuntime();
    const result = await runtime.chat({
      model: 'openrouter/a/b',
      messages: [{ role: 'user', content: '你好' }],
    });

    expect(result.ok).toBe(false);
    expect(generate).not.toHaveBeenCalled();
  });

  it('解析提供商与条目并拒绝跨提供商配置', async () => {
    const key = encodeIdeCloudModelKey({ providerId: 'p1', entryId: 'e1' });
    const resolve = jest.fn(() => ({ ok: false, error: '提供商不匹配' }) as const);
    const { runtime, generate } = makeRuntime({ resolve });
    const result = await runtime.chat({
      model: key,
      messages: [{ role: 'user', content: '你好' }],
    });

    expect(resolve).toHaveBeenCalledWith(decodeIdeCloudModelKey(key));
    expect(result).toEqual({ ok: false, error: '提供商不匹配' });
    expect(generate).not.toHaveBeenCalled();
  });

  it('把工具调用转回 OpenAI 兼容形状', async () => {
    const key = encodeIdeCloudModelKey({ providerId: 'p1', entryId: 'e1' });
    const { runtime, createModel } = makeRuntime();
    const result = await runtime.chat({
      model: key,
      messages: [
        { role: 'system', content: '系统' },
        { role: 'user', content: '查一下' },
      ],
    });

    expect(createModel).toHaveBeenCalledWith(CONFIG);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const value = result.value as {
      choices: Array<{
        message: {
          content: string;
          tool_calls: Array<{ id: string; type: string; function: { name: string; arguments: string } }>;
        };
        finish_reason: string | null;
      }>;
    };
    expect(value.choices[0].message.content).toBe('你好');
    expect(value.choices[0].message.tool_calls[0]).toMatchObject({
      id: 'call-1',
      type: 'function',
      function: { name: 'lookup', arguments: '{"q":"x"}' },
    });
  });

  it('JSON Schema 请求通过系统提示约束 JSON，不启用会触发解析失败的 Output.object', async () => {
    const key = encodeIdeCloudModelKey({ providerId: 'p1', entryId: 'e1' });
    const { runtime, generate } = makeRuntime();
    const result = await runtime.chat({
      model: key,
      messages: [{ role: 'user', content: '给出选项' }],
      response_format: {
        type: 'json_schema',
        json_schema: {
          schema: {
            type: 'object',
            properties: { choices: { type: 'array' } },
            required: ['choices'],
          },
        },
      },
    });

    expect(result.ok).toBe(true);
    const call = (generate.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(call.output).toBeUndefined();
    const messages = call.messages as Array<{ role: string; content: unknown }>;
    expect(messages[0].role).toBe('system');
    expect(JSON.stringify(messages[0].content)).toContain('choices');
    expect(JSON.stringify(messages[0].content)).toContain('JSON');
  });
});
