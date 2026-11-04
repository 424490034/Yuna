import type { LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';
import { buildChatCompletionsBody } from '../../core/nativeRequestBody';
import type { ModelCapabilities } from '../../core/types';
import { shouldOmitReasoningEffort } from '../requestCompatPolicyCore';

// info 本批兼容轴以可选位挂在能力对象上，测试按能力对象直接构造
interface CompatCaps extends ModelCapabilities {
  supportsStrictMode?: boolean;
  toolStrictMode?: 'all_strict' | 'none' | 'mixed';
  supportsToolChoice?: boolean;
  supportsForcedToolChoice?: boolean;
  supportsMultipleSystemMessages?: boolean;
  supportsReasoningParams?: boolean;
  omitReasoningEffort?: boolean;
}

// info 最小能力位（必填位集中补齐，用例只关心差异字段）
function buildCaps(overrides: Partial<CompatCaps> = {}): ModelCapabilities {
  return {
    contextWindow: 128_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: false,
    ...overrides,
  };
}

// info 单 system + user 会话
function basePrompt(): LanguageModelV3Prompt {
  return [
    { role: 'system', content: 'you are a helper' },
    { role: 'user', content: 'hi' },
  ] as LanguageModelV3Prompt;
}

// info 两条 system 交错 + user 会话（多 system 合并用例）
function multiSystemPrompt(): LanguageModelV3Prompt {
  return [
    { role: 'system', content: 'first' },
    { role: 'user', content: 'hi' },
    { role: 'system', content: 'second' },
  ] as LanguageModelV3Prompt;
}

// info 最小 function 工具定义（V3 入参形态）
function functionTool(name: string): Record<string, unknown> {
  return {
    type: 'function',
    name,
    description: '',
    inputSchema: { type: 'object', properties: {} },
  };
}

// info 构造调用选项（prompt 与工具/工具选择由用例覆盖）
function buildOptions(overrides: Record<string, unknown> = {}): LanguageModelV3CallOptions {
  return { prompt: basePrompt(), ...overrides } as unknown as LanguageModelV3CallOptions;
}

// info 取请求体工具函数对象的 strict 取值
function readStrictValues(body: Record<string, unknown>): Array<boolean | undefined> {
  const tools = body.tools as Array<{ function: { strict?: boolean } }>;
  return tools.map((tool) => tool.function.strict);
}

describe('工具 strict 兼容轴（supportsStrictMode / toolStrictMode）', () => {
  test('supportsStrictMode=true：所有工具注入 strict:true', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildOptions({ tools: [functionTool('read'), functionTool('write')] }),
      false,
      buildCaps({ supportsStrictMode: true }),
    );
    expect(readStrictValues(body)).toEqual([true, true]);
  });

  test('toolStrictMode=none：工具不携带 strict 键', () => {
    const body = buildChatCompletionsBody(
      'deepseek-v4',
      buildOptions({ tools: [functionTool('read')] }),
      false,
      buildCaps({ supportsStrictMode: false, toolStrictMode: 'none' }),
    );
    expect(readStrictValues(body)).toEqual([undefined]);
  });

  test('toolStrictMode=mixed：保留工具原本声明，不注入 strict', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildOptions({ tools: [functionTool('read')] }),
      false,
      buildCaps({ toolStrictMode: 'mixed' }),
    );
    expect(readStrictValues(body)).toEqual([undefined]);
  });

  test('未声明 strict 轴：工具定义与历史逐位一致', () => {
    const plain = buildChatCompletionsBody(
      'gpt-4.1',
      buildOptions({ tools: [functionTool('read')] }),
      false,
      buildCaps(),
    );
    expect(JSON.stringify(plain.tools)).toBe(
      JSON.stringify([
        {
          type: 'function',
          function: {
            name: 'read',
            description: '',
            parameters: { type: 'object', properties: {} },
          },
        },
      ]),
    );
  });
});

describe('多 system 合并兼容轴（supportsMultipleSystemMessages）', () => {
  test('声明不支持多条 system：合并为首条 system，内容按顺序拼接', () => {
    const body = buildChatCompletionsBody(
      'glm-5',
      buildOptions({ prompt: multiSystemPrompt() }),
      false,
      buildCaps({ supportsMultipleSystemMessages: false }),
    );
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    expect(messages.map((message) => message.role)).toEqual(['system', 'user']);
    expect(messages[0]?.content).toBe('first\n\nsecond');
    expect(messages[1]?.content).toBe('hi');
  });

  test('未声明该轴：多条 system 消息原样发送', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildOptions({ prompt: multiSystemPrompt() }),
      false,
      buildCaps(),
    );
    const messages = body.messages as Array<{ role: string }>;
    expect(messages.map((message) => message.role)).toEqual(['system', 'user', 'system']);
  });
});

describe('tool_choice 门控兼容轴（supportsToolChoice / supportsForcedToolChoice）', () => {
  test('supportsToolChoice=false：移除 tool_choice，工具列表保留', () => {
    const body = buildChatCompletionsBody(
      'deepseek-v4',
      buildOptions({ tools: [functionTool('read')], toolChoice: 'required' }),
      false,
      buildCaps({ supportsToolChoice: false, supportsForcedToolChoice: false }),
    );
    expect(body.tool_choice).toBeUndefined();
    expect((body.tools as unknown[]).length).toBe(1);
  });

  test('supportsForcedToolChoice=false 且强制选择：降级为 auto', () => {
    const body = buildChatCompletionsBody(
      'qwen3-max',
      buildOptions({
        tools: [functionTool('read')],
        toolChoice: { type: 'tool', toolName: 'read' },
      }),
      false,
      buildCaps({ supportsForcedToolChoice: false }),
    );
    expect(body.tool_choice).toBe('auto');
  });

  test('supportsForcedToolChoice=false 且请求 auto：保持 auto（不触发降级）', () => {
    const body = buildChatCompletionsBody(
      'qwen3-max',
      buildOptions({ tools: [functionTool('read')], toolChoice: 'auto' }),
      false,
      buildCaps({ supportsForcedToolChoice: false }),
    );
    expect(body.tool_choice).toBe('auto');
  });

  test('未声明门控轴且强制选择：保留 function 对象形态（历史行为）', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildOptions({
        tools: [functionTool('read')],
        toolChoice: { type: 'tool', toolName: 'read' },
      }),
      false,
      buildCaps(),
    );
    expect(body.tool_choice).toEqual({ type: 'function', function: { name: 'read' } });
  });

  test('未声明门控轴且无显式选择：默认 auto（历史行为）', () => {
    const body = buildChatCompletionsBody(
      'gpt-4.1',
      buildOptions({ tools: [functionTool('read')] }),
      false,
      buildCaps(),
    );
    expect(body.tool_choice).toBe('auto');
  });
});

describe('reasoning 参数省略门控（shouldOmitReasoningEffort）', () => {
  test('supportsReasoningParams=false：判定省略 reasoning_effort', () => {
    expect(shouldOmitReasoningEffort(buildCaps({ supportsReasoningParams: false }))).toBe(true);
  });

  test('omitReasoningEffort=true：判定省略 reasoning_effort', () => {
    expect(shouldOmitReasoningEffort(buildCaps({ omitReasoningEffort: true }))).toBe(true);
  });

  test('未声明该轴：不省略（历史行为）', () => {
    expect(shouldOmitReasoningEffort(buildCaps())).toBe(false);
  });
});
