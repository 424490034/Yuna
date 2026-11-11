/**
 * @jest-environment node
 */
// info 覆盖 Gemini 请求侧思考签名回放：能力位关闭保持原样、开启时剥离

import type { DynamicToolUIPart, ReasoningUIPart, TextUIPart, UIMessage } from 'ai'

import type { GeminiGenerateContentRequest } from '../GeminiMessageConverter'
import { GeminiMessageConverter } from '../GeminiMessageConverter'

// info 构造含思考 / 文本 / 函数调用签名的历史请求
function buildRequest(): GeminiGenerateContentRequest {
  return {
    contents: [
      {
        role: 'model',
        parts: [
          { text: 'thought', thought: true, thoughtSignature: 'THOUGHT_SIG' },
          { text: 'answer', thoughtSignature: 'TEXT_SIG' },
        ],
      },
      {
        role: 'model',
        parts: [
          {
            functionCall: { name: 'read_file', args: { path: 'a.txt' } },
            thoughtSignature: 'CALL_SIG',
          },
        ],
      },
      {
        role: 'user',
        parts: [{ functionResponse: { name: 'read_file', response: { ok: true } } }],
      },
    ],
  }
}

// info 按 part 类型查找首个匹配项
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

describe('GeminiMessageConverter 思考签名回放', () => {
  it('能力位缺省时原样保留签名', () => {
    const converter = new GeminiMessageConverter()
    const messages = converter.toUIMessages(buildRequest())

    const reasoning = findPart<ReasoningUIPart>(messages, 'reasoning')
    const text = findPart<TextUIPart>(messages, 'text')
    const tool = findPart<DynamicToolUIPart>(messages, 'dynamic-tool')

    expect(reasoning?.providerMetadata?.google?.thoughtSignature).toBe('THOUGHT_SIG')
    expect(text?.providerMetadata?.google?.thoughtSignature).toBe('TEXT_SIG')
    expect(tool?.callProviderMetadata?.google?.thoughtSignature).toBe('CALL_SIG')
  })

  it('能力位显式关闭时同样原样保留签名', () => {
    const converter = new GeminiMessageConverter({
      capabilities: { base64SkipThoughtSignature: false },
    })
    const messages = converter.toUIMessages(buildRequest())
    const tool = findPart<DynamicToolUIPart>(messages, 'dynamic-tool')

    expect(tool?.callProviderMetadata?.google?.thoughtSignature).toBe('CALL_SIG')
  })

  it('能力位开启时请求侧剥离全部签名', () => {
    const converter = new GeminiMessageConverter({
      capabilities: { base64SkipThoughtSignature: true },
    })
    const messages = converter.toUIMessages(buildRequest())

    const reasoning = findPart<ReasoningUIPart>(messages, 'reasoning')
    const text = findPart<TextUIPart>(messages, 'text')
    const tool = findPart<DynamicToolUIPart>(messages, 'dynamic-tool')

    expect(reasoning?.providerMetadata?.google?.thoughtSignature).toBeUndefined()
    expect(text?.providerMetadata?.google?.thoughtSignature).toBeUndefined()
    expect(tool?.callProviderMetadata?.google?.thoughtSignature).toBeUndefined()
    // info 剥离签名不影响工具调用与结果的配对
    expect(tool?.toolName).toBe('read_file')
    expect(tool?.state).toBe('output-available')
  })
})
