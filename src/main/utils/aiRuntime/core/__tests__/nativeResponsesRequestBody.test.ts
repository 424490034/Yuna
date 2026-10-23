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
