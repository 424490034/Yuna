/**
 * @jest-environment node
 */
// info 覆盖思考签名回放兼容轴：能力位解析、剥离纯函数与协议门控

import type { ModelCapabilities } from '../../core/types'
import {
  resolveThoughtSignatureReplayMode,
  shouldStripThoughtSignature,
  stripThoughtSignatureFromMetadata,
  stripThoughtSignatureFromPart,
} from '../thoughtSignatureCompatCore'
import {
  applyWireCompatAxesToCapabilities,
  resolveWireCompatAxes,
} from '../requestCompatPolicyCore'

// info 构造最小能力位（仅补齐必填项，用例只关心签名轴）
function buildCaps(overrides: Partial<ModelCapabilities> = {}): ModelCapabilities {
  return {
    contextWindow: 128_000,
    supportsTools: true,
    supportsReasoning: false,
    supportsVision: false,
    ...overrides,
  }
}

describe('思考签名回放形态解析', () => {
  it('能力位缺省时保持原样回放', () => {
    expect(resolveThoughtSignatureReplayMode(undefined)).toBe('replay')
    expect(shouldStripThoughtSignature(undefined)).toBe(false)
  })

  it('能力位显式为 false 时保持原样回放', () => {
    expect(resolveThoughtSignatureReplayMode({ base64SkipThoughtSignature: false })).toBe('replay')
    expect(shouldStripThoughtSignature({ base64SkipThoughtSignature: false })).toBe(false)
  })

  it('能力位开启时切换为剥离形态', () => {
    expect(resolveThoughtSignatureReplayMode({ base64SkipThoughtSignature: true })).toBe('strip')
    expect(shouldStripThoughtSignature({ base64SkipThoughtSignature: true })).toBe(true)
  })
})

describe('思考签名剥离纯函数', () => {
  it('剥离 part 签名时返回新对象且不改写入参', () => {
    const original = { functionCall: { name: 'read_file' }, thoughtSignature: 'SIG' }
    const stripped = stripThoughtSignatureFromPart(original)
    expect(stripped.thoughtSignature).toBeUndefined()
    expect(original.thoughtSignature).toBe('SIG')
  })

  it('未携带签名的 part 原样返回', () => {
    const original: { text: string; thoughtSignature?: string } = { text: 'hello' }
    expect(stripThoughtSignatureFromPart(original)).toBe(original)
  })

  it('剥离 metadata 签名时清理空的 google 节点', () => {
    const original = { google: { thoughtSignature: 'SIG' } }
    expect(stripThoughtSignatureFromMetadata(original)).toBeUndefined()
    expect(original.google.thoughtSignature).toBe('SIG')
  })

  it('metadata 还含其他 google 字段时仅移除签名', () => {
    const stripped = stripThoughtSignatureFromMetadata({
      google: { thoughtSignature: 'SIG', groundingMetadata: { webSearchQueries: [] } },
    })
    expect(stripped?.google).toEqual({ groundingMetadata: { webSearchQueries: [] } })
  })
})

describe('思考签名兼容轴解析（requestCompatPolicyCore）', () => {
  it('Gemini 协议显式声明时开启剥离轴', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'gemini-3-pro',
      vendorId: 'gateway',
      apiProtocol: 'google-gemini',
      compat: { base64SkipThoughtSignature: true },
    })
    expect(axes.base64SkipThoughtSignature).toBe(true)
  })

  it('Gemini 协议缺省时不声明任何轴（零漂移）', () => {
    const axes = resolveWireCompatAxes({
      modelId: 'gemini-3-pro',
      vendorId: 'google',
      apiProtocol: 'google-gemini',
    })
    expect(axes).toEqual({})
  })

  it('能力位注入命中 Gemini 协议并保持 copy-on-write', () => {
    const caps = buildCaps()
    const injected = applyWireCompatAxesToCapabilities(
      caps,
      'gemini-3-pro',
      'gateway',
      'google-gemini',
      { base64SkipThoughtSignature: true },
    )
    expect(injected.base64SkipThoughtSignature).toBe(true)
    expect(caps.base64SkipThoughtSignature).toBeUndefined()
  })

  it('非 Gemini 协议不读取剥离轴', () => {
    for (const apiProtocol of ['openai-completions', 'anthropic-messages', 'openai-responses']) {
      const axes = resolveWireCompatAxes({
        modelId: 'gemini-3-pro',
        vendorId: 'gateway',
        apiProtocol,
        compat: { base64SkipThoughtSignature: true },
      })
      expect(axes.base64SkipThoughtSignature).toBeUndefined()
    }
  })

  it('非 Gemini 协议注入能力位时保持缺省', () => {
    const injected = applyWireCompatAxesToCapabilities(
      buildCaps(),
      'gemini-3-pro',
      'gateway',
      'anthropic-messages',
      { base64SkipThoughtSignature: true },
    )
    expect(injected.base64SkipThoughtSignature).toBeUndefined()
  })
})
