import type { LanguageModelV3CallOptions } from '@ai-sdk/provider';
import { buildChatCompletionsBody } from './nativeRequestBody';
import type { ModelCapabilities } from './types';

/** 构造最小可用的调用选项（prompt 空数组即可满足类型） */
function makeOptions() {
  return { prompt: [] };
}

/** 构造无原生工具能力的能力位（in-band 历史编码分支前提） */
function makeInlineCaps(): ModelCapabilities {
  return {
    contextWindow: 128_000,
    supportsTools: false,
    supportsReasoning: false,
    supportsVision: false,
  };
}

/** 构造带一轮历史工具调用的 prompt（assistant 发起 + tool 回传） */
function makeToolHistoryOptions(): LanguageModelV3CallOptions {
  return {
    prompt: [
      { role: 'user', content: [{ type: 'text', text: '读文件' }] },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: '好的' },
          {
            type: 'tool-call',
            toolCallId: 'tc1',
            toolName: 'read_file',
            input: { path: 'a.ts' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tc1',
            toolName: 'read_file',
            output: { type: 'text', value: '文件内容' },
          },
        ],
      },
    ],
  } as LanguageModelV3CallOptions;
}

/** 构造连续两条 tool 消息的 prompt（并行调用回传） */
function makeParallelToolHistoryOptions(): LanguageModelV3CallOptions {
  return {
    prompt: [
      { role: 'user', content: [{ type: 'text', text: '并行' }] },
      {
        role: 'assistant',
        content: [
          { type: 'tool-call', toolCallId: 'tc1', toolName: 'read_file', input: {} },
          { type: 'tool-call', toolCallId: 'tc2', toolName: 'grep', input: {} },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tc1',
            toolName: 'read_file',
            output: { type: 'text', value: '一' },
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'tc2',
            toolName: 'grep',
            output: { type: 'text', value: '二' },
          },
        ],
      },
    ],
  } as LanguageModelV3CallOptions;
}


/** buildChatCompletionsBody 的 stream_options 门控：仅流式且开关开启时携带 */
describe('buildChatCompletionsBody stream_options gating', () => {
  it('includes stream_options with include_usage when streaming and flag defaults true', () => {
    const body = buildChatCompletionsBody('gpt-4o', makeOptions(), true);
    expect(body.stream_options).toEqual({ include_usage: true });
  });

  it('includes stream_options when streaming and flag explicitly true', () => {
    const body = buildChatCompletionsBody('gpt-4o', makeOptions(), true, undefined, true);
    expect(body.stream_options).toEqual({ include_usage: true });
  });

  it('omits stream_options entirely when streaming and flag is false', () => {
    const body = buildChatCompletionsBody('gpt-4o', makeOptions(), true, undefined, false);
    expect(body.stream_options).toBeUndefined();
  });

  it('keeps non-streaming behavior unchanged without stream_options', () => {
    const body = buildChatCompletionsBody('gpt-4o', makeOptions(), false, undefined, false);
    expect(body.stream_options).toBeUndefined();
    expect(body.stream).toBe(false);
  });
});

/** 构造带一张图片的用户消息 */
function makeImageOptions(): LanguageModelV3CallOptions {
  return {
    prompt: [
      {
        role: 'user',
        content: [
          { type: 'text', text: '看图' },
          { type: 'file', mediaType: 'image/png', data: 'AAAA' },
        ],
      },
    ],
  };
}

/** 构造带工具与 tool_choice 的调用选项 */
function makeToolOptions(): LanguageModelV3CallOptions {
  return {
    prompt: [
      {
        role: 'user',
        content: [{ type: 'text', text: 'hi' }],
      },
    ],
    tools: [
      {
        type: 'function',
        name: 'read',
        description: 'r',
        inputSchema: { type: 'object', properties: {} },
      },
    ],
  };
}

/** 工具能力剥离（能力位驱动）：supportsTools=false 时 tools/tool_choice 一并移除 */
describe('buildChatCompletionsBody 工具能力剥离', () => {
  it('supportsTools=false 移除 tools 与 tool_choice', () => {
    const body = buildChatCompletionsBody('m', makeToolOptions(), false, {
      contextWindow: 128_000,
      supportsTools: false,
      supportsReasoning: false,
      supportsVision: false,
    });
    expect(body.tools).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
  });

  it('supportsTools=true 保持原生工具发送', () => {
    const body = buildChatCompletionsBody('m', makeToolOptions(), false, {
      contextWindow: 128_000,
      supportsTools: true,
      supportsReasoning: false,
      supportsVision: false,
    });
    expect(Array.isArray(body.tools)).toBe(true);
    expect(body.tool_choice).toBe('auto');
  });
});

/** 视觉能力守卫：非视觉模型丢弃图片并以占位文本告知，视觉模型保持 image_url */
describe('buildChatCompletionsBody 视觉效果守卫', () => {
  it('非视觉模型：图片不内联且追加省略占位', () => {
    const body = buildChatCompletionsBody(
      'text-model',
      makeImageOptions(),
      false,
      { supportsVision: false } as ModelCapabilities,
    );
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    expect(typeof messages[0]?.content).toBe('string');
    expect(String(messages[0]?.content)).toContain('看图');
    expect(String(messages[0]?.content)).toContain('image omitted');
  });

  it('视觉模型：图片内联为 image_url 且无占位', () => {
    const body = buildChatCompletionsBody(
      'vision-model',
      makeImageOptions(),
      false,
      { supportsVision: true } as ModelCapabilities,
    );
    const messages = body.messages as Array<{
      role: string;
      content: Array<Record<string, unknown>>;
    }>;
    expect(Array.isArray(messages[0]?.content)).toBe(true);
    expect(JSON.stringify(messages[0]?.content)).toContain('image_url');
    expect(JSON.stringify(messages[0]?.content)).not.toContain('image omitted');
  });
});

/** in-band 历史编码：声明方言后历史 tool_calls 以文本回放，tool 结果转 user 消息 */
describe('buildChatCompletionsBody in-band 历史编码', () => {
  it('deepseek 方言：历史调用编码为区段文本且不再直发原生 tool_calls', () => {
    const body = buildChatCompletionsBody(
      'deepseek-chat',
      makeToolHistoryOptions(),
      true,
      makeInlineCaps(),
      true,
      false,
      { dialectId: 'deepseek' },
    );
    const messages = body.messages as Array<{
      role: string;
      content: string;
      tool_calls?: unknown;
    }>;
    const assistant = messages[1]!;
    expect(assistant.role).toBe('assistant');
    expect(assistant.tool_calls).toBeUndefined();
    expect(assistant.content).toContain('好的');
    expect(assistant.content).toContain(
      '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>read_file<｜tool▁sep｜>{"path":"a.ts"}<｜tool▁call▁end｜><｜tool▁calls▁end｜>',
    );
  });

  it('deepseek 方言：tool 结果转为 user 消息并按 output 令牌包裹', () => {
    const body = buildChatCompletionsBody(
      'deepseek-chat',
      makeToolHistoryOptions(),
      true,
      makeInlineCaps(),
      true,
      false,
      { dialectId: 'deepseek' },
    );
    const messages = body.messages as Array<{ role: string; content: string }>;
    const result = messages[2]!;
    expect(result.role).toBe('user');
    expect(result.content).toBe('<｜tool▁output▁begin｜>文件内容<｜tool▁output▁end｜>');
  });

  it('llama 方言：标签 JSON 调用与 tool_response 结果', () => {
    const body = buildChatCompletionsBody(
      'llama-3.3-70b',
      makeToolHistoryOptions(),
      true,
      makeInlineCaps(),
      true,
      false,
      { dialectId: 'llama' },
    );
    const messages = body.messages as Array<{ role: string; content: string }>;
    expect(messages[1]!.content).toContain(
      '<tool_call>{"name":"read_file","arguments":{"path":"a.ts"}}\n</tool_call>',
    );
    expect(messages[2]!.role).toBe('user');
    expect(messages[2]!.content).toBe('<tool_response>\n文件内容\n</tool_response>');
  });

  it('连续多条 tool 消息合并为单条 user 消息', () => {
    const body = buildChatCompletionsBody(
      'deepseek-chat',
      makeParallelToolHistoryOptions(),
      true,
      makeInlineCaps(),
      true,
      false,
      { dialectId: 'deepseek' },
    );
    const messages = body.messages as Array<{ role: string; content: string }>;
    expect(messages).toHaveLength(3);
    expect(messages[2]!.role).toBe('user');
    expect(messages[2]!.content).toBe(
      '<｜tool▁output▁begin｜>一<｜tool▁output▁end｜>\n<｜tool▁output▁begin｜>二<｜tool▁output▁end｜>',
    );
  });

  it('未声明 in-band 时保持原生 tool_calls 直发（零回归）', () => {
    const body = buildChatCompletionsBody('gpt-5', makeToolHistoryOptions(), true);
    const messages = body.messages as Array<{
      role: string;
      tool_calls?: Array<Record<string, unknown>>;
    }>;
    expect(messages[1]!.tool_calls).toHaveLength(1);
    expect(messages[2]!.role).toBe('tool');
  });

  it('supportsTools=true 原生路径传入方言声明也不启用历史编码', () => {
    const body = buildChatCompletionsBody(
      'm',
      makeToolHistoryOptions(),
      true,
      {
        contextWindow: 128_000,
        supportsTools: true,
        supportsReasoning: false,
        supportsVision: false,
      },
      true,
      false,
      { dialectId: 'deepseek' },
    );
    const messages = body.messages as Array<{
      role: string;
      tool_calls?: unknown[];
    }>;
    expect(messages[1]!.tool_calls).toHaveLength(1);
    expect(messages[2]!.role).toBe('tool');
  });
});

describe('异常 content 归一化（防 provider 组装崩溃）', () => {
  it('user 消息 content 为字符串时按文本处理且不抛', () => {
    const body = buildChatCompletionsBody('m', {
      prompt: [{ role: 'user', content: '裸字符串正文' }],
    } as unknown as LanguageModelV3CallOptions, true);
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    expect(messages).toHaveLength(1);
    expect(messages[0]!.content).toBe('裸字符串正文');
  });

  it('assistant 消息 content 为字符串时按文本处理且不抛', () => {
    const body = buildChatCompletionsBody('m', {
      prompt: [
        { role: 'user', content: [{ type: 'text', text: '继续' }] },
        { role: 'assistant', content: '半截正文' },
      ],
    } as unknown as LanguageModelV3CallOptions, true);
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    expect(messages).toHaveLength(2);
    expect(messages[1]!.role).toBe('assistant');
    expect(messages[1]!.content).toBe('半截正文');
  });

  it('user 消息 content 为未知对象时序列化为文本且不抛', () => {
    const body = buildChatCompletionsBody('m', {
      prompt: [{ role: 'user', content: { nested: 1 } }],
    } as unknown as LanguageModelV3CallOptions, true);
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    expect(messages[0]!.content).toBe('{"nested":1}');
  });
});

describe('工具结果图片投影与提升', () => {
  const imageBase64 = 'A'.repeat(512);
  const visionCaps: ModelCapabilities = {
    contextWindow: 128_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: true,
  };
  const textOnlyCaps: ModelCapabilities = { ...visionCaps, supportsVision: false };

  /** 构造带图片块工具结果的历史消息 */
  function makeToolImageOptions(): LanguageModelV3CallOptions {
    return {
      prompt: [
        { role: 'user', content: [{ type: 'text', text: '看图' }] },
        {
          role: 'assistant',
          content: [
            { type: 'tool-call', toolCallId: 'tc1', toolName: 'view_image', input: {} },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'tc1',
              toolName: 'view_image',
              output: {
                type: 'content',
                value: [
                  { type: 'text', text: '截图结果' },
                  { type: 'image-data', data: imageBase64, mediaType: 'image/png' },
                ],
              },
            },
          ],
        },
      ],
    } as unknown as LanguageModelV3CallOptions;
  }

  it('视觉模型：工具结果图片提升到后续用户 image_url 消息，tool 正文不含 base64', () => {
    const body = buildChatCompletionsBody('glm-5.3', makeToolImageOptions(), false, visionCaps);
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    const serialized = JSON.stringify(body);
    expect(serialized.split(imageBase64).length - 1).toBe(1);
    const toolMessage = messages.find((message) => message.role === 'tool');
    expect(typeof toolMessage?.content).toBe('string');
    expect(String(toolMessage?.content)).toContain('[image attached in following message]');
    expect(String(toolMessage?.content)).not.toContain(imageBase64);
    const hoisted = messages.find(
      (message) =>
        message.role === 'user' &&
        Array.isArray(message.content) &&
        (message.content as Array<{ type?: string }>).some((part) => part.type === 'image_url'),
    );
    expect(hoisted).toBeDefined();
    expect(JSON.stringify(hoisted?.content)).toContain(`data:image/png;base64,${imageBase64}`);
  });

  it('非视觉模型：不提升图片且 tool 正文只留占位，无 base64 外泄', () => {
    const body = buildChatCompletionsBody('glm-5.1', makeToolImageOptions(), false, textOnlyCaps);
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(imageBase64);
    const toolMessage = messages.find((message) => message.role === 'tool');
    expect(String(toolMessage?.content)).toContain('[image omitted: model does not support vision]');
    expect(messages.some((message) => message.role === 'user' && Array.isArray(message.content))).toBe(
      false,
    );
  });

  it('已外置引用标记保持文本占位，不提升为图片', () => {
    const ref = '[图片已外置: .yuna/local/tool-results/t/1.image.png（128 字节）]';
    const options = {
      prompt: [
        { role: 'user', content: [{ type: 'text', text: '看图' }] },
        { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'tc1', toolName: 'view_image', input: {} }] },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'tc1',
              toolName: 'view_image',
              output: {
                type: 'content',
                value: [{ type: 'image-data', data: ref, mediaType: 'image/png' }],
              },
            },
          ],
        },
      ],
    } as unknown as LanguageModelV3CallOptions;
    const body = buildChatCompletionsBody('glm-5.3', options, false, visionCaps);
    const messages = body.messages as Array<{ role: string; content: unknown }>;
    const toolMessage = messages.find((message) => message.role === 'tool');
    expect(String(toolMessage?.content)).toContain('[图片已外置:');
    expect(messages.some((message) => message.role === 'user' && Array.isArray(message.content))).toBe(
      false,
    );
  });
});
