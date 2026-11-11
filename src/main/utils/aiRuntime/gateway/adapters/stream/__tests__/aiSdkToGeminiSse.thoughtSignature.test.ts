/**
 * @jest-environment node
 */
// info 覆盖 Gemini 响应流思考签名外发：能力位关闭保持原样、开启时不再外发

import type { UIMessageChunk } from 'ai'

import { AiSdkToGeminiSse } from '../AiSdkToGeminiSse'

// info 构造携带 google 思考签名的工具调用分片
function buildToolChunk(): UIMessageChunk {
  return {
    type: 'tool-input-available',
    toolCallId: 'call-1',
    toolName: 'read_file',
    input: { path: 'a.txt' },
    providerMetadata: { google: { thoughtSignature: 'CALL_SIG' } },
  } as UIMessageChunk
}

// info 取首个候选首 part 的签名字段
function readSignature(adapter: AiSdkToGeminiSse): string | undefined {
  const events = adapter.transformChunk(buildToolChunk())
  return events[0]?.candidates[0]?.content.parts[0]?.thoughtSignature
}

describe('AiSdkToGeminiSse 思考签名外发', () => {
  it('能力位缺省时原样外发签名', () => {
    const adapter = new AiSdkToGeminiSse({ model: 'gateway:gemini-3-pro' })
    expect(readSignature(adapter)).toBe('CALL_SIG')
  })

  it('能力位显式关闭时原样外发签名', () => {
    const adapter = new AiSdkToGeminiSse({
      model: 'gateway:gemini-3-pro',
      capabilities: { base64SkipThoughtSignature: false },
    })
    expect(readSignature(adapter)).toBe('CALL_SIG')
  })

  it('能力位开启时不再外发签名', () => {
    const adapter = new AiSdkToGeminiSse({
      model: 'gateway:gemini-3-pro',
      capabilities: { base64SkipThoughtSignature: true },
    })
    expect(readSignature(adapter)).toBeUndefined()
  })

  it('能力位开启时非流式响应也不携带签名', () => {
    const adapter = new AiSdkToGeminiSse({
      model: 'gateway:gemini-3-pro',
      capabilities: { base64SkipThoughtSignature: true },
    })
    adapter.transformChunk(buildToolChunk())
    const response = adapter.buildNonStreamingResponse()
    expect(response.candidates[0]?.content.parts[0]?.thoughtSignature).toBeUndefined()
  })
})
