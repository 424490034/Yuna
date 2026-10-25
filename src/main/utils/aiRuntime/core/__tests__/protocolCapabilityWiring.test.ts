/**
 * @jest-environment node
 */
// info 协议能力矩阵接线测试：已登记协议收紧能力位，未知协议不改变既有推断
import { resolveProtocolCapabilities, supportsProtocolCapability } from '../protocolCapabilityMatrix';
import { resolveModelCapabilities } from '../modelCapabilities';

describe('resolveModelCapabilities × 协议能力矩阵', () => {
  it('openai-completions 协议保持工具与视觉能力', () => {
    const caps = resolveModelCapabilities('gpt-4.1', 'openai', 'openai-completions');
    expect(caps.supportsTools).toBe(true);
    expect(caps.supportsVision).toBe(true);
  });

  it('未登记协议不收紧既有推断', () => {
    const baseline = resolveModelCapabilities('gpt-4.1', 'openai');
    const withUnknown = resolveModelCapabilities('gpt-4.1', 'openai', 'unknown-protocol');
    expect(withUnknown.supportsTools).toBe(baseline.supportsTools);
    expect(withUnknown.supportsVision).toBe(baseline.supportsVision);
  });

  it('矩阵查询未知协议返回保守全 false', () => {
    expect(supportsProtocolCapability('unknown-protocol', 'tools')).toBe(false);
    expect(resolveProtocolCapabilities('unknown-protocol')).toEqual({
      tools: false,
      vision: false,
      thinkingReplay: false,
      promptCache: false,
      nativeCompaction: false,
      streaming: false,
    });
  });
});
