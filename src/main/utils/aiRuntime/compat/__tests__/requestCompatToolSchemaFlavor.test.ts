import type { LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';
import { buildChatCompletionsBody } from '../../core/nativeRequestBody';
import type { ModelCapabilities } from '../../core/types';
import {
  resolveToolSchemaFlavor,
  resolveWireCompatAxes,
  type ToolSchemaFlavor,
} from '../requestCompatPolicyCore';

// info 兼容轴可选位挂在能力对象上，用例可直接构造
interface CompatCaps extends ModelCapabilities {
  toolSchemaFlavor?: ToolSchemaFlavor;
}

// info 构造最小能力位
function buildCaps(overrides: Partial<CompatCaps> = {}): ModelCapabilities {
  return {
    contextWindow: 128_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: false,
    ...overrides,
  };
}

/** 最小 system + user 会话 */
function basePrompt(): LanguageModelV3Prompt {
  return [
    { role: 'system', content: 'you are a helper' },
    { role: 'user', content: 'hi' },
  ] as LanguageModelV3Prompt;
}

/** 构造只带一个 function tool 的调用选项 */
function callOptionsWithTool(
  inputSchema: Record<string, unknown>,
): LanguageModelV3CallOptions {
  return {
    prompt: basePrompt(),
    tools: [
      {
        type: 'function',
        name: 'lookup',
        description: '测试工具',
        inputSchema,
      },
    ],
  } as unknown as LanguageModelV3CallOptions;
}

/** 取请求体里首个工具的 parameters */
function firstParameters(body: Record<string, unknown>): Record<string, unknown> {
  const tools = body.tools as Array<{
    function?: { parameters?: Record<string, unknown> };
  }>;
  return tools[0]?.function?.parameters ?? {};
}

describe('工具 schema 方言轴解析', () => {
  it('kimi 厂商：命中文档型 MFJS 清洗', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'kimi-k3',
      vendorId: 'kimi',
      apiProtocol: 'openai-completions',
    });
    expect(axes.toolSchemaFlavor).toBe('moonshot-mfjs');
  });

  it('本地推理后端：命中语法约束清洗', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'local-model',
      vendorId: 'vllm',
      apiProtocol: 'openai-completions',
    });
    expect(axes.toolSchemaFlavor).toBe('grammar');
  });

  it('openrouter 网关：不套用上游 schema 方言', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'kimi-k3',
      vendorId: 'openrouter',
      apiProtocol: 'openai-completions',
    });
    expect(axes.toolSchemaFlavor).toBeUndefined();
  });

  it('未声明能力位：解析返回 undefined（保持历史 schema）', () => {
    expect(resolveToolSchemaFlavor(buildCaps())).toBeUndefined();
  });
});

describe('工具 schema 方言接线', () => {
  it('moonshot-mfjs：const→enum、oneOf→anyOf、去校验关键字、nullable 类型收窄', () => {
    const body = buildChatCompletionsBody(
      'kimi-k3',
      callOptionsWithTool({
        type: 'object',
        properties: {
          mode: { const: 'fast' },
          note: { type: 'string', format: 'uri', minLength: 2 },
          maybe: { type: ['string', 'null'], nullable: true },
          choice: { oneOf: [{ type: 'string' }, { type: 'number' }] },
        },
        required: ['mode'],
      }),
      false,
      buildCaps({ toolSchemaFlavor: 'moonshot-mfjs' }),
    );
    const parameters = firstParameters(body);
    const properties = parameters.properties as Record<
      string,
      Record<string, unknown>
    >;
    expect(properties.mode).toEqual({ enum: ['fast'], type: 'string' });
    expect(properties.note).toEqual({ type: 'string' });
    expect(properties.maybe).toEqual({ type: 'string' });
    expect(properties.choice).toEqual({
      anyOf: [{ type: 'string' }, { type: 'number' }],
    });
    expect(parameters.required).toEqual(['mode']);
  });

  it('grammar：裸布尔子 schema 展开为标量联合', () => {
    const body = buildChatCompletionsBody(
      'local-model',
      callOptionsWithTool({
        type: 'object',
        properties: {
          list: { type: 'array', items: true },
        },
      }),
      false,
      buildCaps({ toolSchemaFlavor: 'grammar' }),
    );
    const parameters = firstParameters(body);
    const properties = parameters.properties as Record<
      string,
      Record<string, unknown>
    >;
    const items = properties.list.items as { anyOf?: Array<{ type: string }> };
    expect(items.anyOf).toHaveLength(6);
    expect(items.anyOf?.map((entry) => entry.type)).toEqual([
      'string',
      'number',
      'boolean',
      'object',
      'array',
      'null',
    ]);
  });

  it('未声明方言：校验关键字与类型数组保持历史形态', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      callOptionsWithTool({
        type: 'object',
        properties: {
          note: { type: 'string', format: 'uri', minLength: 2 },
          maybe: { type: ['string', 'null'] },
        },
      }),
      false,
      buildCaps(),
    );
    const parameters = firstParameters(body);
    const properties = parameters.properties as Record<
      string,
      Record<string, unknown>
    >;
    expect(properties.note).toEqual({
      type: 'string',
      format: 'uri',
      minLength: 2,
    });
    expect(properties.maybe).toEqual({ type: ['string', 'null'] });
  });
});
