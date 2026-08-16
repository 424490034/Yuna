// info /v1beta gemini 路由纯函数单测（路径解析与保留 id 校验）
import {
  GEMINI_GENERATE_METHODS,
  buildGeminiRequestSpec,
  parseModelMethod,
} from '../routes/geminiSpec'

describe('parseModelMethod', () => {
  it('解析标准 models/{model}:{method} 路径', () => {
    expect(parseModelMethod('p1:m1:generateContent')).toEqual({
      model: 'p1:m1',
      method: 'generateContent',
    })
  })

  it('解析时剥离尾部哨兵后缀', () => {
    expect(parseModelMethod('p1:m1@yuan:generateContent')).toEqual({
      model: 'p1:m1',
      method: 'generateContent',
    })
  })

  it('模型名无冒号（缺 providerId 段）返回 null', () => {
    expect(parseModelMethod('p1m1')).toBeNull()
  })

  it('路径以冒号结尾（缺 method 段）返回 null', () => {
    expect(parseModelMethod('p1:m1:')).toBeNull()
  })

  it('空路径返回 null', () => {
    expect(parseModelMethod('')).toBeNull()
  })
})

describe('GEMINI_GENERATE_METHODS', () => {
  it('包含三个支持方法（含 countTokens）', () => {
    expect(GEMINI_GENERATE_METHODS.has('generateContent')).toBe(true)
    expect(GEMINI_GENERATE_METHODS.has('streamGenerateContent')).toBe(true)
    expect(GEMINI_GENERATE_METHODS.has('countTokens')).toBe(true)
  })
})

describe('buildGeminiRequestSpec', () => {
  it('合法路径返回完整请求规格（stream 判定 + 哨兵剥离）', () => {
    expect(
      buildGeminiRequestSpec('p1:m1@yuan:streamGenerateContent'),
    ).toEqual({
      model: 'p1:m1',
      method: 'streamGenerateContent',
      streaming: true,
    })
  })

  it('generateContent 判定为非流式', () => {
    expect(buildGeminiRequestSpec('p1:m1:generateContent')).toEqual({
      model: 'p1:m1',
      method: 'generateContent',
      streaming: false,
    })
  })

  it('哨兵嵌在中段时透传（仅剥尾部哨兵，中段随模型名进入解析层）', () => {
    // info 场景：p1:m1@yuan:m2 的哨兵不在尾部，模型名原样透传，由 provider 解析层拒绝
    expect(buildGeminiRequestSpec('p1:m1@yuan:m2:generateContent')).toEqual({
      model: 'p1:m1@yuan:m2',
      method: 'generateContent',
      streaming: false,
    })
  })

  it('路径非法返回 null', () => {
    expect(buildGeminiRequestSpec('p1m1')).toBeNull()
    expect(buildGeminiRequestSpec('')).toBeNull()
  })

  it('countTokens 判定为非流式', () => {
    expect(buildGeminiRequestSpec('p1:m1:countTokens')).toEqual({
      model: 'p1:m1',
      method: 'countTokens',
      streaming: false,
    })
  })
})
