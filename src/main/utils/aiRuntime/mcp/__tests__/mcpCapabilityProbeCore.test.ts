/**
 * @jest-environment node
 */
// info MCP 能力消费测试：运行时状态映射四态、未探测惰性等待、探测失败保守回退
import {
  decideMcpCapabilityConsumption,
  mapMcpRuntimeProbe,
} from '../mcpCapabilityProbeCore';

describe('mapMcpRuntimeProbe', () => {
  it('已连接映射为可用', () => {
    expect(mapMcpRuntimeProbe('connected')).toEqual({ ok: true, available: true });
  });

  it('错误与崩溃映射为探测失败并保留原因', () => {
    expect(mapMcpRuntimeProbe('error', '握手失败')).toEqual({
      ok: false,
      reason: '握手失败',
    });
    expect(mapMcpRuntimeProbe('crashed')).toEqual({ ok: false, reason: 'MCP 状态 crashed' });
  });

  it('未连接映射为探测失败', () => {
    expect(mapMcpRuntimeProbe('disconnected')).toEqual({ ok: false, reason: 'MCP 未连接' });
  });

  it('连接进行中映射为未探测', () => {
    expect(mapMcpRuntimeProbe('connecting')).toBeNull();
    expect(mapMcpRuntimeProbe('reconnecting')).toBeNull();
    expect(mapMcpRuntimeProbe('pending-trust')).toBeNull();
  });
});

describe('decideMcpCapabilityConsumption', () => {
  it('来源禁用时跳过并标记禁用', () => {
    const { plan, decision } = decideMcpCapabilityConsumption({
      enabled: false,
      status: 'connected',
    });
    expect(plan).toMatchObject({ state: 'unavailable', reportDisabled: true, action: 'skip' });
    expect(decision).toBe('keep');
  });

  it('已连接时使用能力本体', () => {
    const { plan, decision } = decideMcpCapabilityConsumption({
      enabled: true,
      status: 'connected',
    });
    expect(plan).toMatchObject({ state: 'available', usable: true, action: 'use' });
    expect(decision).toBe('register');
  });

  it('连接进行中按未探测保守保留旧工具', () => {
    const { plan, decision } = decideMcpCapabilityConsumption({
      enabled: true,
      status: 'connecting',
    });
    expect(plan).toMatchObject({ state: 'unprobed', reportUnknown: true, action: 'probe' });
    expect(decision).toBe('keep');
  });

  it('探测失败时保守回退且不误报禁用', () => {
    const { plan, decision } = decideMcpCapabilityConsumption({
      enabled: true,
      status: 'error',
      error: '连接被拒绝',
    });
    expect(plan).toMatchObject({ state: 'probe_failed', reportDisabled: false, action: 'degrade' });
    expect(decision).toBe('keep');
  });
});
