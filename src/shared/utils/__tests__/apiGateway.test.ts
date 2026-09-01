// info 网关模型地址与 gemini 哨兵函数单测
import {
  ANTIGRAVITY_MODEL_PATH_SEPARATOR,
  GEMINI_GATEWAY_MODEL_SUFFIX,
  formatGatewayModelId,
  formatGeminiGatewayModelId,
  isReservedGeminiGatewayModelId,
  normalizeAntigravityModelPath,
  stripGeminiGatewayModelSuffix,
} from '../apiGateway'

describe('formatGatewayModelId', () => {
  it('拼接 providerId:apiModelId 地址', () => {
    expect(formatGatewayModelId('custom-abc', 'gemini-3-flash')).toBe(
      'custom-abc:gemini-3-flash',
    )
  })

  it('providerId 含冒号时抛错（地址无法回拆）', () => {
    expect(() => formatGatewayModelId('corp:west', 'm1')).toThrow(
      /contains ":"/,
    )
  })
})

describe('gemini 哨兵后缀', () => {
  it('常量值为 @yuan', () => {
    expect(GEMINI_GATEWAY_MODEL_SUFFIX).toBe('@yuan')
  })

  it('formatGemini 在地址后追加哨兵', () => {
    expect(formatGeminiGatewayModelId('p1', 'flash')).toBe('p1:flash@yuan')
  })

  it('strip 剥离一个尾部哨兵', () => {
    expect(stripGeminiGatewayModelSuffix('p1:flash@yuan')).toBe('p1:flash')
  })

  it('strip 无哨兵时原样返回', () => {
    expect(stripGeminiGatewayModelSuffix('p1:flash')).toBe('p1:flash')
  })

  it('strip 双重哨兵只剥一层', () => {
    expect(stripGeminiGatewayModelSuffix('p1:flash@yuan@yuan')).toBe(
      'p1:flash@yuan',
    )
  })

  it('isReserved 判定尾部哨兵', () => {
    expect(isReservedGeminiGatewayModelId('p1:flash@yuan')).toBe(true)
    expect(isReservedGeminiGatewayModelId('p1:flash')).toBe(false)
  })
})

describe('normalizeAntigravityModelPath', () => {
  it('常量为 /models/', () => {
    expect(ANTIGRAVITY_MODEL_PATH_SEPARATOR).toBe('/models/')
  })

  it('providerId/models/model 还原为 providerId:model', () => {
    expect(normalizeAntigravityModelPath('p1/models/gemini-2.5-pro')).toBe(
      'p1:gemini-2.5-pro',
    )
  })

  it('无分隔符时原样返回', () => {
    expect(normalizeAntigravityModelPath('p1:model')).toBe('p1:model')
  })

  it('model 段含 /models/ 时仅按首个分隔拆分（嵌套模型 id 保留）', () => {
    expect(normalizeAntigravityModelPath('p1/models/x/models/y')).toBe(
      'p1:x/models/y',
    )
  })

  it('model 段为空时原样返回', () => {
    expect(normalizeAntigravityModelPath('p1/models/')).toBe('p1/models/')
  })

  it('providerId 段含冒号时原样返回（无法唯一拆分）', () => {
    expect(normalizeAntigravityModelPath('a:b/models/m')).toBe('a:b/models/m')
  })
})
