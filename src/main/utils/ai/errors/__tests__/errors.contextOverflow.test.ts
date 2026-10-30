/**
 * @jest-environment node
 */
// info isContextOverflowError 溢出证据判定单测
// info 覆盖：多 provider 溢出文案形态（OpenAI/Anthropic/Bedrock/Gemini/Groq/llama.cpp/国内网关中文）与回归

import { isContextOverflowError } from '../errors';

describe('isContextOverflowError 溢出证据判定', () => {
  it('既有形态不回归（Anthropic/OpenAI/413/网关码）', () => {
    expect(isContextOverflowError('prompt is too long: 200000 tokens > 128000')).toBe(true);
    expect(isContextOverflowError('maximum context length is 128000 tokens')).toBe(true);
    expect(isContextOverflowError('413 request entity too large')).toBe(true);
    expect(isContextOverflowError('model_context_window_exceeded')).toBe(true);
  });

  it('Bedrock / Gemini / Groq / llama.cpp / LM Studio / MiniMax / Kimi 形态', () => {
    expect(isContextOverflowError('input is too long for requested model')).toBe(true);
    expect(isContextOverflowError('input token count 300000 exceeds the maximum: 128000')).toBe(true);
    expect(isContextOverflowError('please reduce the length of the messages')).toBe(true);
    expect(isContextOverflowError('input exceeds the available context size')).toBe(true);
    expect(isContextOverflowError('prompt is greater than the context length')).toBe(true);
    expect(isContextOverflowError('context window exceeds limit')).toBe(true);
    expect(isContextOverflowError('exceeded model token limit')).toBe(true);
  });

  it('通用 token 上限形态（too many tokens / token limit exceeded）', () => {
    expect(isContextOverflowError('too many tokens in request')).toBe(true);
    expect(isContextOverflowError('token limit exceeded for this model')).toBe(true);
  });

  it('国内网关中文形态（上下文/对话长度超限）', () => {
    expect(isContextOverflowError('输入的上下文长度超出模型限制')).toBe(true);
    expect(isContextOverflowError('对话长度超限，请缩减历史消息')).toBe(true);
    expect(isContextOverflowError('输入 token 超限')).toBe(true);
    expect(isContextOverflowError('上下文窗口已超出')).toBe(true);
  });

  it('非溢出错误不误判', () => {
    expect(isContextOverflowError(undefined)).toBe(false);
    expect(isContextOverflowError('')).toBe(false);
    expect(isContextOverflowError('net::ERR_FAILED')).toBe(false);
    expect(isContextOverflowError('rate limit exceeded, too many requests')).toBe(false);
    expect(isContextOverflowError('invalid api key')).toBe(false);
  });
});
