/**
 * reasoning_content 回传测试 — thinking 模式历史 assistant 消息必须回传思考内容
 */
import type { LanguageModelV3Prompt } from '@ai-sdk/provider';
import {
  buildChatCompletionsBody,
  needsReasoningContent,
  toOpenAiMessages,
} from '../nativeRequestBody';
import { resolveModelCapabilities } from '../modelCapabilities';
import type { ModelCapabilities } from '../types';

/** 构造最小能力位（默认支持工具、不支持视觉，便于消息投影断言） */
const caps = (over: Partial<ModelCapabilities> = {}): ModelCapabilities => ({
  contextWindow: 128_000,
  supportsTools: true,
  supportsReasoning: true,
  supportsVision: false,
  ...over,
});

/** DeepSeek V4 形态：带 tools 时所有历史 assistant 消息都必须回传思考 */
const deepseekCaps = caps({
  requiresReasoningContentForToolCalls: true,
  requiresReasoningContentForAllAssistantTurns: true,
  syntheticReasoningContentFallback: '',
});

/** 仅要求工具轮次回传的能力位 */
const toolCallOnlyCaps = caps({
  requiresReasoningContentForToolCalls: true,
  syntheticReasoningContentFallback: '',
});

/** 含思考块的 assistant 消息 */
const assistantWithReasoning: LanguageModelV3Prompt[number] = {
  role: 'assistant',
  content: [
    { type: 'reasoning', text: '先看目录' },
    { type: 'text', text: '我来读取文件' },
  ],
};

/** 含多段思考块的 assistant 消息 */
const assistantWithTwoReasonings: LanguageModelV3Prompt[number] = {
  role: 'assistant',
  content: [
    { type: 'reasoning', text: '第一段' },
    { type: 'reasoning', text: '第二段' },
    { type: 'text', text: '正文' },
  ],
};

/** 不含思考块的 assistant 消息（历史版本落库形态） */
const assistantTextOnly: LanguageModelV3Prompt[number] = {
  role: 'assistant',
  content: [{ type: 'text', text: '已完成' }],
};

/** 带工具调用的 assistant 消息 */
const assistantWithToolCall: LanguageModelV3Prompt[number] = {
  role: 'assistant',
  content: [
    { type: 'text', text: '读取中' },
    { type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: { path: 'a.ts' } },
  ],
};

/** 用户消息 */
const userMessage: LanguageModelV3Prompt[number] = {
  role: 'user',
  content: [{ type: 'text', text: '继续' }],
};

/** 系统消息 */
const systemMessage: LanguageModelV3Prompt[number] = {
  role: 'system',
  content: '你是助手',
};

/** 取首条消息，缺失时直接失败（避免非空断言） */
const firstMessage = (messages: Array<Record<string, unknown>>): Record<string, unknown> => {
  const [message] = messages;
  if (!message) {
    throw new Error('消息投影结果为空');
  }
  return message;
};

/** 最小函数工具定义 */
const readTool = {
  type: 'function' as const,
  name: 'read',
  inputSchema: { type: 'object' as const, properties: {} },
};

describe('needsReasoningContent', () => {
  it('声明要求但未声明补齐文本 → 仍需补齐（补齐文本缺省空串）', () => {
    // info 判定依据只有能力位要求，不存在「要求为真但因缺补齐文本而静默不补」的死角
    const capability = caps({
      requiresReasoningContentForToolCalls: true,
      requiresReasoningContentForAllAssistantTurns: true,
    });
    expect(needsReasoningContent(capability, true, true)).toBe(true);
  });

  it('无任何要求 → 不补齐', () => {
    expect(needsReasoningContent(caps(), true, true)).toBe(false);
  });

  it('带 tools 且要求全部轮次 → 补齐', () => {
    expect(needsReasoningContent(deepseekCaps, true, false)).toBe(true);
  });

  it('不带 tools 且仅要求工具轮次 → 非工具轮不补齐', () => {
    expect(needsReasoningContent(deepseekCaps, false, false)).toBe(false);
  });

  it('非工具轮声明工具轮要求 → 不补齐', () => {
    expect(needsReasoningContent(toolCallOnlyCaps, false, false)).toBe(false);
  });

  it('工具轮命中工具轮要求 → 补齐', () => {
    expect(needsReasoningContent(toolCallOnlyCaps, false, true)).toBe(true);
  });
});

describe('toOpenAiMessages（思考回传）', () => {
  it('已有思考块 → 写入 reasoning_content', () => {
    const out = toOpenAiMessages([assistantWithReasoning], { capabilities: deepseekCaps, hasTools: true });
    expect(firstMessage(out)).toHaveProperty('reasoning_content', '先看目录');
  });

  it('多段思考块 → 按顺序换行拼接', () => {
    const out = toOpenAiMessages([assistantWithTwoReasonings], { capabilities: deepseekCaps, hasTools: true });
    expect(firstMessage(out)).toHaveProperty('reasoning_content', '第一段\n第二段');
  });

  it('缺失思考块 + 带 tools → 补空串（键必须存在）', () => {
    const out = toOpenAiMessages([assistantTextOnly], { capabilities: deepseekCaps, hasTools: true });
    expect(firstMessage(out)).toHaveProperty('reasoning_content', '');
  });

  it('缺失思考块 + 不带 tools + 非工具轮 → 不写该键', () => {
    const out = toOpenAiMessages([assistantTextOnly], { capabilities: deepseekCaps, hasTools: false });
    expect(firstMessage(out)).not.toHaveProperty('reasoning_content');
  });

  it('未声明要求 → 不写该键（其他 provider 请求体不受影响）', () => {
    const out = toOpenAiMessages([assistantTextOnly], { capabilities: caps(), hasTools: true });
    expect(firstMessage(out)).not.toHaveProperty('reasoning_content');
  });

  it('有真实思考正文但未声明回放能力 → 也不写该键', () => {
    // info 未声明回放的 OpenAI 兼容端点可能拒绝未知消息字段，真实思考正文同样受能力位管控
    const out = toOpenAiMessages([assistantWithReasoning], { capabilities: caps(), hasTools: true });
    expect(firstMessage(out)).not.toHaveProperty('reasoning_content');
  });

  it('工具轮缺失思考块 + 声明工具轮要求 → 补空串且保留 tool_calls', () => {
    const out = toOpenAiMessages([assistantWithToolCall], { capabilities: toolCallOnlyCaps, hasTools: false });
    const message = firstMessage(out);
    expect(message).toHaveProperty('reasoning_content', '');
    expect(message.tool_calls).toHaveLength(1);
  });

  it('user / system 消息不写 reasoning_content', () => {
    const out = toOpenAiMessages([systemMessage, userMessage], { capabilities: deepseekCaps, hasTools: true });
    expect(out[0]).not.toHaveProperty('reasoning_content');
    expect(out[1]).not.toHaveProperty('reasoning_content');
  });
});

describe('toOpenAiMessages（软性回放 replayReasoningContentWhenAvailable）', () => {
  /** Kimi/OpenRouter 形态：接受但不强求 reasoning_content */
  const softCaps = caps({ replayReasoningContentWhenAvailable: true });

  it('有真实思考 → 写入 reasoning_content（续写提示）', () => {
    const out = toOpenAiMessages([assistantWithReasoning], { capabilities: softCaps, hasTools: true });
    expect(firstMessage(out)).toHaveProperty('reasoning_content', '先看目录');
  });

  it('缺失思考 → 不写该键（软性回放不合成占位）', () => {
    const out = toOpenAiMessages([assistantTextOnly], { capabilities: softCaps, hasTools: true });
    expect(firstMessage(out)).not.toHaveProperty('reasoning_content');
  });

  it('软性回放同样不触发 needsReasoningContent 补齐', () => {
    expect(needsReasoningContent(softCaps, true, true)).toBe(false);
    expect(needsReasoningContent(softCaps, false, true)).toBe(false);
  });
});

describe('buildChatCompletionsBody（带 tools 触发补齐）', () => {
  it('带 tools → 历史 assistant 缺失思考也补键', () => {
    const body = buildChatCompletionsBody(
      'deepseek-v4',
      { prompt: [systemMessage, userMessage, assistantTextOnly], tools: [readTool] },
      true,
      deepseekCaps,
    );
    const messages = body.messages as Array<Record<string, unknown>>;
    expect(messages[2]).toHaveProperty('reasoning_content', '');
    expect(body.tools).toHaveLength(1);
  });

  it('不带 tools → 不补键', () => {
    const body = buildChatCompletionsBody(
      'deepseek-v4',
      { prompt: [systemMessage, userMessage, assistantTextOnly] },
      true,
      deepseekCaps,
    );
    const messages = body.messages as Array<Record<string, unknown>>;
    expect(messages[2]).not.toHaveProperty('reasoning_content');
    expect(body.tools).toBeUndefined();
  });
});

describe('resolveModelCapabilities（思考回传能力位）', () => {
  it('R1 及其别名同样要求回传 reasoning_content（该 400 正是未回传导致）', () => {
    for (const modelId of ['deepseek-r1', 'deepseek-reasoner']) {
      const resolved = resolveModelCapabilities(modelId, 'deepseek');
      expect(resolved.requiresReasoningContentForToolCalls).toBe(true);
      expect(resolved.requiresReasoningContentForAllAssistantTurns).toBe(true);
      expect(resolved.syntheticReasoningContentFallback).toBe('');
    }
  });

  it('V4 / V3 思考模型：带 tools 时所有轮次都要回传', () => {
    for (const modelId of ['deepseek-v4', 'deepseek-v3.2']) {
      const resolved = resolveModelCapabilities(modelId, 'deepseek');
      expect(resolved.requiresReasoningContentForAllAssistantTurns).toBe(true);
    }
  });

  it('deepseek-chat 别名：带 tools 时全轮回传（思考模式默认开启）', () => {
    const resolved = resolveModelCapabilities('deepseek-chat', 'deepseek');
    expect(resolved.requiresReasoningContentForToolCalls).toBe(true);
    expect(resolved.requiresReasoningContentForAllAssistantTurns).toBe(true);
  });

  it('代理路由的带前缀模型 id 仍命中能力规则', () => {
    // info 代理路由模型 id 形如 'deepseek/deepseek-chat'：按纯模型名匹配才不会被缓存能力覆盖
    const resolved = resolveModelCapabilities('deepseek/deepseek-chat', 'openrouter');
    expect(resolved.requiresReasoningContentForToolCalls).toBe(true);
  });

  it('非 DeepSeek provider 不受影响', () => {
    const resolved = resolveModelCapabilities('gpt-4o', 'openai');
    expect(resolved.requiresReasoningContentForToolCalls).toBeUndefined();
    expect(resolved.requiresReasoningContentForAllAssistantTurns).toBeUndefined();
    expect(resolved.syntheticReasoningContentFallback).toBeUndefined();
    expect(resolved.replayReasoningContentWhenAvailable).toBeUndefined();
  });

  it('Kimi 家族：软性回放真实思考，无硬性要求与合成占位', () => {
    for (const [modelId, vendorId] of [
      ['kimi-k2-0905', 'kimi'],
      ['moonshotai/kimi-k2-thinking', 'openrouter'],
    ] as const) {
      const resolved = resolveModelCapabilities(modelId, vendorId);
      expect(resolved.replayReasoningContentWhenAvailable).toBe(true);
      expect(resolved.requiresReasoningContentForToolCalls).toBeUndefined();
      expect(resolved.syntheticReasoningContentFallback).toBeUndefined();
    }
  });

  it('OpenRouter 托管非规则族模型：vendor 默认开启软性回放', () => {
    const resolved = resolveModelCapabilities('some-vendor/any-reasoning-model', 'openrouter');
    expect(resolved.replayReasoningContentWhenAvailable).toBe(true);
  });

  it('zai / zhipu vendor：软性回放提示（zai 系接受 reasoning_content 续写）', () => {
    expect(resolveModelCapabilities('zai-GLM-4.6', 'zai').replayReasoningContentWhenAvailable).toBe(true);
    expect(resolveModelCapabilities('glm-4.6', 'zhipu').replayReasoningContentWhenAvailable).toBe(true);
  });
});

describe('toOpenAiMessages（出口字段方言 reasoningContentField）', () => {
  it('声明字段方言 → 真实思考写入该字段', () => {
    const out = toOpenAiMessages(
      [assistantWithReasoning],
      {
        capabilities: caps({ replayReasoningContentWhenAvailable: true, reasoningContentField: 'reasoning' }),
        hasTools: true,
      },
    );
    expect(firstMessage(out)).toHaveProperty('reasoning', '先看目录');
    expect(firstMessage(out)).not.toHaveProperty('reasoning_content');
  });

  it('声明字段方言 → 缺失补齐同样写入该字段', () => {
    const out = toOpenAiMessages(
      [assistantTextOnly],
      {
        capabilities: caps({
          requiresReasoningContentForAllAssistantTurns: true,
          syntheticReasoningContentFallback: '',
          reasoningContentField: 'reasoning_text',
        }),
        hasTools: true,
      },
    );
    expect(firstMessage(out)).toHaveProperty('reasoning_text', '');
    expect(firstMessage(out)).not.toHaveProperty('reasoning_content');
  });

  it('未声明方言 → 缺省 reasoning_content（既有行为不变）', () => {
    const out = toOpenAiMessages([assistantWithReasoning], { capabilities: deepseekCaps, hasTools: true });
    expect(firstMessage(out)).toHaveProperty('reasoning_content', '先看目录');
  });
});

describe('toOpenAiMessages（LiteLLM thinking_blocks 透传）', () => {
  /** 带签发戳的签名块 assistant 消息 */
  const signedAssistant = (options: {
    signature?: string;
    redactedData?: string;
    issuingModel?: string;
    text?: string;
  }): LanguageModelV3Prompt[number] =>
    ({
      role: 'assistant',
      content: [
        {
          type: 'reasoning',
          text: options.text ?? '思考原文',
          providerOptions: {
            ...(options.signature ? { anthropic: { signature: options.signature } } : {}),
            ...(options.redactedData
              ? { anthropic: { redactedData: options.redactedData } }
              : {}),
            ...(options.issuingModel ? { yuna: { issuingModel: options.issuingModel } } : {}),
          },
        },
        { type: 'text', text: '正文' },
      ],
    }) as unknown as LanguageModelV3Prompt[number];

  it('签发一致的真实签名块 → 透传 thinking_blocks', () => {
    const out = toOpenAiMessages(
      [signedAssistant({ signature: 'sig_raw', issuingModel: 'claude-x' })],
      { modelId: 'claude-x' },
    );
    expect(firstMessage(out).thinking_blocks).toEqual([
      { type: 'thinking', thinking: '思考原文', signature: 'sig_raw' },
    ]);
  });

  it('签发与当前模型不一致 → 不透传（跨模型签名失配防护）', () => {
    const out = toOpenAiMessages(
      [signedAssistant({ signature: 'sig_raw', issuingModel: 'claude-old' })],
      { modelId: 'claude-x' },
    );
    expect(firstMessage(out)).not.toHaveProperty('thinking_blocks');
  });

  it('无签发戳旧数据 → 不透传（待新落库数据覆盖）', () => {
    const out = toOpenAiMessages(
      [signedAssistant({ signature: 'sig_raw' })],
      { modelId: 'claude-x' },
    );
    expect(firstMessage(out)).not.toHaveProperty('thinking_blocks');
  });

  it('Responses 签名槽（整项 JSON）→ 不透传', () => {
    const responsesSlot = JSON.stringify({
      type: 'reasoning',
      id: 'rs_1',
      encrypted_content: 'enc',
    });
    const out = toOpenAiMessages(
      [signedAssistant({ signature: responsesSlot, issuingModel: 'claude-x' })],
      { modelId: 'claude-x' },
    );
    expect(firstMessage(out)).not.toHaveProperty('thinking_blocks');
  });

  it('脱敏块（签发一致）→ redacted_thinking 形态透传', () => {
    const out = toOpenAiMessages(
      [signedAssistant({ redactedData: 'blob', issuingModel: 'claude-x', text: '' })],
      { modelId: 'claude-x' },
    );
    expect(firstMessage(out).thinking_blocks).toEqual([
      { type: 'redacted_thinking', data: 'blob' },
    ]);
  });
});

describe('toOpenAiMessages（历史思考文本回传 requiresThinkingAsText）', () => {
  it('Mistral vendor 能力 → 思考定界并入正文，不写思考字段', () => {
    const mistralCaps = resolveModelCapabilities('mistral-small-2506', 'mistral');
    expect(mistralCaps.requiresThinkingAsText).toBe(true);
    const out = toOpenAiMessages([assistantWithReasoning], { capabilities: mistralCaps });
    const message = firstMessage(out);
    expect(message.content).toBe('<thinking>\n先看目录\n</thinking>\n\n我来读取文件');
    expect(message).not.toHaveProperty('reasoning_content');
  });

  it('有正文但无思考 → 正文原样', () => {
    const mistralCaps = resolveModelCapabilities('mistral-small-2506', 'mistral');
    const out = toOpenAiMessages([assistantTextOnly], { capabilities: mistralCaps });
    expect(firstMessage(out).content).toBe('已完成');
    expect(firstMessage(out)).not.toHaveProperty('reasoning_content');
  });

  it('文本回传优先级高于软回放（共存时以文本形态为准）', () => {
    const out = toOpenAiMessages(
      [assistantWithReasoning],
      {
        capabilities: caps({
          requiresThinkingAsText: true,
          replayReasoningContentWhenAvailable: true,
        }),
      },
    );
    const message = firstMessage(out);
    expect(String(message.content)).toContain('<thinking>');
    expect(message).not.toHaveProperty('reasoning_content');
  });
});
