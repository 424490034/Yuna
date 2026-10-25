// info ProtocolAdapterRegistry 单测：按请求协议选择适配器、未知协议回退
import {
  isGatewayProtocol,
  listProtocolAdapters,
  resolveProtocolAdapter,
} from '../ProtocolAdapterRegistry';

describe('ProtocolAdapterRegistry', () => {
  // info 三种受支持协议均能解析到对应适配器
  it('按协议返回匹配的适配器', () => {
    expect(resolveProtocolAdapter('anthropic')?.protocol).toBe('anthropic');
    expect(resolveProtocolAdapter('openai')?.protocol).toBe('openai');
    expect(resolveProtocolAdapter('openai-responses')?.protocol).toBe(
      'openai-responses',
    );
  });

  // info 未知协议返回 undefined，由调用方回退既有链路
  it('未知协议返回 undefined', () => {
    expect(resolveProtocolAdapter('gemini')).toBeUndefined();
    expect(isGatewayProtocol('gemini')).toBe(false);
  });

  // info 枚举包含全部协议适配器
  it('枚举全部协议适配器', () => {
    expect(listProtocolAdapters()).toHaveLength(3);
  });
});
