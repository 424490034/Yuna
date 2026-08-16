// info 网关模型地址与 gemini 哨兵函数单测
import {
  GEMINI_GATEWAY_MODEL_SUFFIX,
  formatGatewayModelId,
  formatGeminiGatewayModelId,
  isReservedGeminiGatewayModelId,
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
