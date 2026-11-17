/**
 * @jest-environment node
 */
// info OpenAI 输出链路的 Gemini 思考签名外发测试（extra_content / 能力位剥离）

import type { UIMessageChunk } from 'ai'

import { AiSdkToOpenAiSse, type OpenAiCompatibleChunk } from '../AiSdkToOpenAiSse'

/** 构造携带签名的工具调用分片 */
function buildToolChunk(namespace: 'google' | 'vertex') {
  return {
    type: 'tool-input-available',
    toolCallId: 'call-1',
    toolName: 'read_file',
    input: { path: 'a.txt' },
    providerMetadata: { [namespace]: { thoughtSignature: 'CALL_SIG' } },
  } as UIMessageChunk
}

/** 从事件中取工具调用分片 */
function findToolEvent(events: OpenAiCompatibleChunk[]): OpenAiCompatibleChunk | undefined {
  return events.find((event) => event.choices[0]?.delta.tool_calls !== undefined)
}

describe('AiSdkToOpenAiSse 思考签名外发', () => {
  it('把 google 签名包装为工具调用的 extra_content', () => {
    const adapter = new AiSdkToOpenAiSse({ model: 'gateway:gemini-3-pro' })
    const toolEvent = findToolEvent(adapter.transformChunk(buildToolChunk('google')))

    expect(toolEvent?.choices[0]?.delta.tool_calls?.[0]?.extra_content).toEqual({
      google: { thought_signature: 'CALL_SIG' },
    })
  });

  it('vertex 命名空间原样保留', () => {
    const adapter = new AiSdkToOpenAiSse({ model: 'gateway:gemini-3-pro' })
    const toolEvent = findToolEvent(adapter.transformChunk(buildToolChunk('vertex')))

    expect(toolEvent?.choices[0]?.delta.tool_calls?.[0]?.extra_content).toEqual({
      vertex: { thought_signature: 'CALL_SIG' },
    })
  });

  it('能力位关闭时不外发签名', () => {
    const adapter = new AiSdkToOpenAiSse({
      model: 'gateway:gemini-3-pro',
      capabilities: { base64SkipThoughtSignature: true },
    })
    const toolEvent = findToolEvent(adapter.transformChunk(buildToolChunk('google')))

    expect(toolEvent?.choices[0]?.delta.tool_calls?.[0]?.extra_content).toBeUndefined()
  });

  it('无签名分片不产生 extra_content', () => {
    const adapter = new AiSdkToOpenAiSse({ model: 'gateway:gemini-3-pro' })
    const toolEvent = findToolEvent(
      adapter.transformChunk({
        type: 'tool-input-available',
        toolCallId: 'call-2',
        toolName: 'read_file',
        input: {},
      } as UIMessageChunk),
    )

    expect(toolEvent?.choices[0]?.delta.tool_calls?.[0]).not.toHaveProperty('extra_content')
  });

  it('非流式响应同样携带 extra_content', () => {
    const adapter = new AiSdkToOpenAiSse({ model: 'gateway:gemini-3-pro' })
    adapter.transformChunk(buildToolChunk('google'))
    const response = adapter.buildNonStreamingResponse()
    const toolCall = response.choices[0]?.message.tool_calls?.[0] as
      | (Record<string, unknown> & { extra_content?: Record<string, unknown> })
      | undefined

    expect(toolCall?.extra_content).toEqual({ google: { thought_signature: 'CALL_SIG' } })
  });
});
