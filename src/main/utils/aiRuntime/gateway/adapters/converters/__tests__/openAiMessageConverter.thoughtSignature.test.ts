/**
 * @jest-environment node
 */
// info OpenAI 输入链路的 Gemini 思考签名回放测试（extra_content / 消息级别名 / 能力位剥离）

import type { DynamicToolUIPart, ReasoningUIPart, UIMessage } from 'ai'

import type { ExtendedChatCompletionCreateParams } from '../OpenAiMessageConverter'
import { OpenAiMessageConverter } from '../OpenAiMessageConverter'

/** 构造含签名历史的 OpenAI 请求 */
function buildParams(): ExtendedChatCompletionCreateParams {
  return {
    model: 'gemini-3-pro',
    messages: [
      { role: 'user', content: 'read a.txt' },
      {
        role: 'assistant',
        content: null,
        reasoning_content: '思考正文',
        thinking_signature: 'MSG_SIG',
        tool_calls: [
          {
            id: 'call-1',
            type: 'function',
            function: { name: 'read_file', arguments: '{"path":"a.txt"}' },
            extra_content: { google: { thought_signature: 'CALL_SIG' } },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'call-1', content: 'ok' },
    ],
  } as unknown as ExtendedChatCompletionCreateParams
}

/** 查首个指定类型 part */
function findPart<T extends UIMessage['parts'][number]>(
  messages: UIMessage[],
  type: T['type'],
): T | undefined {
  for (const message of messages) {
    for (const part of message.parts) {
      if (part.type === type) return part as T
    }
  }
  return undefined
}

describe('OpenAiMessageConverter 思考签名回放', () => {
  it('消息级签名回放到 reasoning part，extra_content 回放到工具调用', () => {
    const converter = new OpenAiMessageConverter()
    const messages = converter.toUIMessages(buildParams())

    const reasoning = findPart<ReasoningUIPart>(messages, 'reasoning')
    const tool = findPart<DynamicToolUIPart>(messages, 'dynamic-tool')

    expect(reasoning?.providerMetadata?.google?.thoughtSignature).toBe('MSG_SIG')
    expect(tool?.callProviderMetadata?.google?.thoughtSignature).toBe('CALL_SIG')
  });

  it('vertex 命名空间原样保留', () => {
    const params = buildParams()
    const assistant = params.messages[1] as unknown as Record<string, unknown>
    const toolCalls = assistant.tool_calls as Array<Record<string, unknown>>
    toolCalls[0]!.extra_content = { vertex: { thought_signature: 'VERTEX_SIG' } }

    const converter = new OpenAiMessageConverter()
    const messages = converter.toUIMessages(params)
    const tool = findPart<DynamicToolUIPart>(messages, 'dynamic-tool')

    expect(tool?.callProviderMetadata?.vertex?.thoughtSignature).toBe('VERTEX_SIG')
  });

  it('签名缺失时只保留正文，不产生空签名槽', () => {
    const params = buildParams()
    const assistant = params.messages[1] as unknown as Record<string, unknown>
    delete assistant.thinking_signature
    const toolCalls = assistant.tool_calls as Array<Record<string, unknown>>
    delete toolCalls[0]!.extra_content

    const converter = new OpenAiMessageConverter()
    const messages = converter.toUIMessages(params)
    const reasoning = findPart<ReasoningUIPart>(messages, 'reasoning')
    const tool = findPart<DynamicToolUIPart>(messages, 'dynamic-tool')

    expect(reasoning?.providerMetadata).toBeUndefined()
    expect(tool?.callProviderMetadata).toBeUndefined()
    expect(tool?.toolName).toBe('read_file')
  });

  it('能力位关闭时剥离全部历史签名', () => {
    const converter = new OpenAiMessageConverter({
      capabilities: { base64SkipThoughtSignature: true },
    });
    const messages = converter.toUIMessages(buildParams())
    const reasoning = findPart<ReasoningUIPart>(messages, 'reasoning')
    const tool = findPart<DynamicToolUIPart>(messages, 'dynamic-tool')

    expect(reasoning?.providerMetadata).toBeUndefined()
    expect(tool?.callProviderMetadata).toBeUndefined()
  });

  it('跨轮签名按各自轮次回放，不串用', () => {
    const params = {
      model: 'gemini-3-pro',
      messages: [
        { role: 'user', content: 'first' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call-a',
              type: 'function',
              function: { name: 'read_file', arguments: '{}' },
              extra_content: { google: { thought_signature: 'SIG_A' } },
            },
          ],
        },
        { role: 'tool', tool_call_id: 'call-a', content: 'ok' },
        { role: 'user', content: 'second' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call-b',
              type: 'function',
              function: { name: 'read_file', arguments: '{}' },
              extra_content: { google: { thought_signature: 'SIG_B' } },
            },
          ],
        },
        { role: 'tool', tool_call_id: 'call-b', content: 'ok' },
      ],
    } as unknown as ExtendedChatCompletionCreateParams

    const converter = new OpenAiMessageConverter()
    const messages = converter.toUIMessages(params)
    const tools = messages
      .flatMap((message) => message.parts)
      .filter((part): part is DynamicToolUIPart => part.type === 'dynamic-tool')

    expect(tools).toHaveLength(2)
    expect(tools[0]?.callProviderMetadata?.google?.thoughtSignature).toBe('SIG_A')
    expect(tools[1]?.callProviderMetadata?.google?.thoughtSignature).toBe('SIG_B')
  });
});
