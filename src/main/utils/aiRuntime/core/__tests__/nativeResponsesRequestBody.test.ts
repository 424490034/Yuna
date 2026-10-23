/**
 * Responses 请求体思考回放测试 — 思考项输入重建 + 密文 include 门控
 */
import type { LanguageModelV3CallOptions, LanguageModelV3Prompt } from '@ai-sdk/provider';
import { buildResponsesBody, toResponsesInput } from '../nativeResponsesRequestBody';
import { resolveModelCapabilities } from '../modelCapabilities';

/** 流式捕获落库的思考项整项 JSON（含 id 与密文） */
const reasoningItem = {
  type: 'reasoning',
  id: 'rs_1',
  encrypted_content: 'enc_blob',
  summary: [{ type: 'summary_text', text: '推理摘要' }],
};

/** 含可回放思考项的 assistant 消息（签名槽为整项 JSON） */
const assistantWithReplay = {
  role: 'assistant',
  content: [
    {
      type: 'reasoning',
      text: '推理摘要',
      providerOptions: { anthropic: { signature: JSON.stringify(reasoningItem) } },
    },
    { type: 'text', text: '答复' },
  ],
} as unknown as LanguageModelV3Prompt[number];

/** 签名槽为 Anthropic 不透明签名（非 JSON）的 assistant 消息 */
const assistantWithAnthropicSig = {
  role: 'assistant',
  content: [
    {
      type: 'reasoning',
      text: '思考原文',
      providerOptions: { anthropic: { signature: 'sig_abc123==' } },
    },
    { type: 'text', text: '答复' },
  ],
} as unknown as LanguageModelV3Prompt[number];

/** 签名槽为非 reasoning 类型 JSON（不构造残缺/错类思考项） */
const assistantWithWrongTypeJson = {
  role: 'assistant',
  content: [
    {
      type: 'reasoning',
      text: '思考原文',
      providerOptions: { anthropic: { signature: '{"type":"function_call"}' } },
    },
    { type: 'text', text: '答复' },
  ],
} as unknown as LanguageModelV3Prompt[number];

/** 最小调用参数（buildResponsesBody 仅消费可选字段） */
const opts = (prompt: LanguageModelV3Prompt): LanguageModelV3CallOptions =>
  ({ prompt }) as LanguageModelV3CallOptions;

describe('toResponsesInput（思考项回放）', () => {
  it('整项 JSON 签名 → 重建 reasoning 输入项并置于响应消息之前', () => {
    const { input } = toResponsesInput([assistantWithReplay], { replayReasoningItems: true });
    expect(input).toHaveLength(2);
    expect(input[0]).toEqual(reasoningItem);
    expect(input[1]).toEqual({
      role: 'assistant',
      content: [{ type: 'output_text', text: '答复' }],
    });
  });

  it('Anthropic 不透明签名（非 JSON）→ 跳过思考项，响应消息照常', () => {
    const { input } = toResponsesInput([assistantWithAnthropicSig], { replayReasoningItems: true });
    expect(input).toHaveLength(1);
    expect(input[0]).toEqual({
      role: 'assistant',
      content: [{ type: 'output_text', text: '答复' }],
    });
  });

  it('签名 JSON 非 reasoning 类型 → 跳过', () => {
    const { input } = toResponsesInput([assistantWithWrongTypeJson], { replayReasoningItems: true });
    expect(input).toHaveLength(1);
    expect(input[0]).not.toHaveProperty('type', 'reasoning');
  });
});

describe('buildResponsesBody（思考密文 include 门控）', () => {
  it('openai vendor → 携带 include 请求思考密文', () => {
    const body = buildResponsesBody('gpt-5', opts([]), true, 'openai');
    expect(body.include).toEqual(['reasoning.encrypted_content']);
  });

  it('未声明密文能力的 vendor → 不带 include（未知端点该枚举会 400）', () => {
    const body = buildResponsesBody('glm-4.6', opts([]), true, 'zhipu');
    expect(body).not.toHaveProperty('include');
    const noVendor = buildResponsesBody('gpt-5', opts([]), true);
    expect(noVendor).not.toHaveProperty('include');
  });

  it('未声明密文能力的端点 → 思考项整体不回放（防切换端点被输入形态拒绝）', () => {
    const body = buildResponsesBody('glm-4.6', opts([assistantWithReplay]), true, 'zhipu');
    const input = body.input as Array<Record<string, unknown>>;
    expect(input.some((item) => item.type === 'reasoning')).toBe(false);
    expect(input[0]).toEqual({
      role: 'assistant',
      content: [{ type: 'output_text', text: '答复' }],
    });
  });

  it('思考回放输入项照常进入请求体 input', () => {
    const body = buildResponsesBody('gpt-5', opts([assistantWithReplay]), false, 'openai');
    const input = body.input as Array<Record<string, unknown>>;
    expect(input[0]).toEqual(reasoningItem);
  });
});

describe('resolveModelCapabilities（密文请求能力位）', () => {
  it('官方 OpenAI vendor 默认声明密文请求', () => {
    expect(resolveModelCapabilities('gpt-5', 'openai').requestsReasoningEncryptedContent).toBe(true);
  });

  it('第三方 vendor 不默认声明', () => {
    expect(
      resolveModelCapabilities('glm-4.6', 'zhipu').requestsReasoningEncryptedContent,
    ).toBeUndefined();
    expect(
      resolveModelCapabilities('deepseek-chat', 'deepseek').requestsReasoningEncryptedContent,
    ).toBeUndefined();
  });
});

describe('toResponsesInput（必回放合成占位）', () => {
  /** 仅工具调用的响应轮（无思考、无正文） */
  const assistantToolTurn = {
    role: 'assistant',
    content: [
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: { path: 'a.ts' } },
    ],
  } as unknown as LanguageModelV3Prompt[number];

  /** 仅正文的响应轮 */
  const assistantTextTurn = {
    role: 'assistant',
    content: [{ type: 'text', text: '答复' }],
  } as unknown as LanguageModelV3Prompt[number];

  /** 带存证正文但签名为 Anthropic 不透明形态（不可解析为思考项） */
  const assistantCarriedTurn = {
    role: 'assistant',
    content: [
      { type: 'reasoning', text: '存证思考', providerOptions: { anthropic: { signature: 'sig_abc' } } },
      { type: 'text', text: '答复' },
    ],
  } as unknown as LanguageModelV3Prompt[number];

  const requiresAll = { replayReasoningItems: true, requiresReasoningItem: 'allTurns' as const };

  it('allTurns：缺思考项的产出轮 → 轮首合成占位（无存证正文用非空占位）', () => {
    const { input } = toResponsesInput([assistantToolTurn], requiresAll);
    expect(input[0]).toEqual({
      type: 'reasoning',
      summary: [],
      content: [{ type: 'reasoning_text', text: 'reasoning unavailable' }],
    });
    expect(input[1]).toHaveProperty('type', 'function_call');
  });

  it('allTurns：不可解析签名的存证正文 → 占位携带该正文（原生项不发）', () => {
    const { input } = toResponsesInput([assistantCarriedTurn], requiresAll);
    expect(input[0]).toEqual({
      type: 'reasoning',
      summary: [],
      content: [{ type: 'reasoning_text', text: '存证思考' }],
    });
    expect(input[1]).toEqual({
      role: 'assistant',
      content: [{ type: 'output_text', text: '答复' }],
    });
    expect(input.some((item) => item.type === 'reasoning')).toBe(true);
    expect(input).toHaveLength(2);
  });

  it('toolTurns：非工具轮不合成', () => {
    const { input } = toResponsesInput([assistantTextTurn], {
      replayReasoningItems: true,
      requiresReasoningItem: 'toolTurns',
    });
    expect(input).toHaveLength(1);
    expect(input[0]).not.toHaveProperty('type', 'reasoning');
  });

  it('toolTurns：工具轮合成', () => {
    const { input } = toResponsesInput([assistantToolTurn], {
      replayReasoningItems: true,
      requiresReasoningItem: 'toolTurns',
    });
    expect(input[0]).toHaveProperty('type', 'reasoning');
  });

  it('未开启必回放 → 不合成（既有回放行为不变）', () => {
    const { input } = toResponsesInput([assistantToolTurn], { replayReasoningItems: true });
    expect(input).toHaveLength(1);
    expect(input[0]).toHaveProperty('type', 'function_call');
  });

  it('空轮（无任何产出）不合成', () => {
    const emptyTurn = {
      role: 'assistant',
      content: [],
    } as unknown as LanguageModelV3Prompt[number];
    const { input } = toResponsesInput([emptyTurn], requiresAll);
    expect(input).toHaveLength(0);
  });

  it('必文填充：summary-only 原生项 → content 补 summary 正文', () => {
    const summaryOnly = JSON.stringify({
      type: 'reasoning',
      id: 'rs_1',
      summary: [{ type: 'summary_text', text: '摘要正文' }],
    });
    const turn = {
      role: 'assistant',
      content: [
        { type: 'reasoning', text: 'x', providerOptions: { anthropic: { signature: summaryOnly } } },
        { type: 'text', text: '答复' },
      ],
    } as unknown as LanguageModelV3Prompt[number];
    const { input } = toResponsesInput([turn], requiresAll);
    expect(input[0]).toEqual({
      type: 'reasoning',
      id: 'rs_1',
      summary: [{ type: 'summary_text', text: '摘要正文' }],
      content: [{ type: 'reasoning_text', text: '摘要正文' }],
    });
  });

  it('必文填充：携带密文的原生项 → 原样回放不改写', () => {
    const encrypted = JSON.stringify({
      type: 'reasoning',
      id: 'rs_2',
      encrypted_content: 'enc_blob',
      summary: [{ type: 'summary_text', text: '摘要' }],
    });
    const turn = {
      role: 'assistant',
      content: [
        { type: 'reasoning', text: 'x', providerOptions: { anthropic: { signature: encrypted } } },
        { type: 'text', text: '答复' },
      ],
    } as unknown as LanguageModelV3Prompt[number];
    const { input } = toResponsesInput([turn], requiresAll);
    expect(input[0]).not.toHaveProperty('content');
    expect(input[0]).toHaveProperty('encrypted_content', 'enc_blob');
    expect(input.some((item) => item.type === 'reasoning' && item.content !== undefined)).toBe(
      false,
    );
  });
});

describe('buildResponsesBody（必回放派生）', () => {
  /** 工具调用响应轮（缺思考项） */
  const assistantToolTurn = {
    role: 'assistant',
    content: [
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'read', input: {} },
    ],
  } as unknown as LanguageModelV3Prompt[number];

  it('deepseek 模型 + 协议端点双声明（requires+requests）→ allTurns 合成生效', () => {
    // info 组合场景：深Seek 模型经 responses 协议的自定义端点（模型规则给 requires，openai vendor 给 requests）
    const body = buildResponsesBody('deepseek-chat', opts([assistantToolTurn]), false, 'openai');
    const input = body.input as Array<Record<string, unknown>>;
    expect(input[0]).toHaveProperty('type', 'reasoning');
    expect(input[1]).toHaveProperty('type', 'function_call');
  });

  it('openai 原生（仅 requests 无 requires）→ 不合成', () => {
    const body = buildResponsesBody('gpt-5', opts([assistantToolTurn]), false, 'openai');
    const input = body.input as Array<Record<string, unknown>>;
    expect(input.some((item) => item.type === 'reasoning')).toBe(false);
    expect(input[0]).toHaveProperty('type', 'function_call');
  });

  it('未声明 requests 的端点 → 即使有 requires 也不合成（防不认识的输入形态）', () => {
    const body = buildResponsesBody('deepseek-chat', opts([assistantToolTurn]), false, 'deepseek');
    const input = body.input as Array<Record<string, unknown>>;
    expect(input.some((item) => item.type === 'reasoning')).toBe(false);
  });
});
