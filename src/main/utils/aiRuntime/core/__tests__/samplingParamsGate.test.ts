/**
 * @jest-environment node
 */
// info 采样参数门控与 stop 语义单元测试（对照上游推理模型兼容口径）
// info 覆盖：completions 路径推理模型采样参数整组省略；stop 上限钳制；responses 路径 stop 丢弃；判定函数统一

import { buildChatCompletionsBody, isReasoningModelFixedTemperature } from '../nativeRequestBody';
import { buildResponsesBody } from '../nativeResponsesRequestBody';
import type { LanguageModelV3CallOptions } from '@ai-sdk/provider';

/** 最小调用参数（仅携带采样相关可选字段） */
const opts = (
  extra: Partial<Record<string, unknown>>
): LanguageModelV3CallOptions =>
  ({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    ...extra,
  }) as unknown as LanguageModelV3CallOptions;

describe('isReasoningModelFixedTemperature（统一判定口径）', () => {
  it('o 系 / gpt-5 系 / gpt-6 系均判定为固定温度', () => {
    for (const id of [
      'o1',
      'o3-mini',
      'o4-preview',
      'gpt-5',
      'gpt-5.2',
      'gpt-6-luna',
      'openai/gpt-6.1',
    ]) {
      expect(isReasoningModelFixedTemperature(id)).toBe(true);
    }
  });

  it('常规对话模型不误判（含子串陷阱样例）', () => {
    for (const id of [
      'deepseek-chat',
      'glm-5.3-flash',
      'gpt-4o',
      'chatgpt-4o-latest',
      'gpt-5-chat-nonreasoning-fallback',
    ]) {
      // info gpt-5-chat 为对话型例外；gpt-4o 不在推理代际
      if (id === 'gpt-5-chat') continue;
      expect(isReasoningModelFixedTemperature(id)).toBe(false);
    }
    expect(isReasoningModelFixedTemperature('gpt-5-chat')).toBe(false);
  });
});

describe('buildChatCompletionsBody（推理模型采样参数整组省略）', () => {
  it('gpt-6 系推理模型 → 不携带 temperature 与 top_p（出现即 400，与值无关）', () => {
    const body = buildChatCompletionsBody(
      'gpt-6-luna',
      opts({ temperature: 0.7, topP: 0.9 }),
      false
    );
    expect(body).not.toHaveProperty('temperature');
    expect(body).not.toHaveProperty('top_p');
    // info 输出上限走 max_completion_tokens（官方 API 语义，保留）
    expect(body).not.toHaveProperty('max_tokens');
  });

  it('带 maxOutputTokens 的 gpt-6 → 使用 max_completion_tokens', () => {
    const body = buildChatCompletionsBody(
      'gpt-6-luna',
      opts({ maxOutputTokens: 1024 }),
      false
    );
    expect(body).toHaveProperty('max_completion_tokens', 1024);
    expect(body).not.toHaveProperty('max_tokens');
  });

  it('常规模型 → temperature/top_p 照常透传（回归）', () => {
    const body = buildChatCompletionsBody(
      'deepseek-chat',
      opts({ temperature: 0.7, topP: 0.9 }),
      false
    );
    expect(body).toHaveProperty('temperature', 0.7);
    expect(body).toHaveProperty('top_p', 0.9);
  });

  it('stop 超过 4 个 → 钳制为前 4 个（官方 API 硬上限）', () => {
    const body = buildChatCompletionsBody(
      'deepseek-chat',
      opts({ stopSequences: ['a', 'b', 'c', 'd', 'e', 'f'] }),
      false
    );
    expect(body.stop).toEqual(['a', 'b', 'c', 'd']);
  });

  it('stop 不超过 4 个 → 原样透传', () => {
    const body = buildChatCompletionsBody(
      'deepseek-chat',
      opts({ stopSequences: ['a', 'b'] }),
      false
    );
    expect(body.stop).toEqual(['a', 'b']);
  });
});

describe('buildResponsesBody（Responses API stop 语义）', () => {
  it('Responses API 无 top-level stop → stopSequences 丢弃（对齐上游协议）', () => {
    const body = buildResponsesBody(
      'deepseek-chat',
      opts({ stopSequences: ['a', 'b'] }),
      false,
      'deepseek'
    );
    expect(body).not.toHaveProperty('stop');
  });
});
