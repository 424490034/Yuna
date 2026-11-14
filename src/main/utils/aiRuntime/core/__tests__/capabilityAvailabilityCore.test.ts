/**
 * @jest-environment node
 */
// info 能力可用性四态测试：可用/不可用/未探测/探测失败，以及消费者回退策略
import {
  CAPABILITY_AVAILABILITY_STATES,
  planCapabilityConsumption,
  resolveCapabilityAvailability,
  runCapabilityWithFallback,
} from '../capabilityAvailabilityCore';

describe('能力可用性四态判定', () => {
  it('四态枚举完整', () => {
    expect(CAPABILITY_AVAILABILITY_STATES).toEqual([
      'available',
      'unavailable',
      'unprobed',
      'probe_failed',
    ]);
  });

  it('显式禁用优先判定为不可用', () => {
    expect(
      resolveCapabilityAvailability({
        enabled: false,
        probe: { ok: true, available: true },
      }),
    ).toBe('unavailable');
  });

  it('没有探测结果判定为未探测', () => {
    expect(resolveCapabilityAvailability({ enabled: true })).toBe('unprobed');
    expect(resolveCapabilityAvailability({ enabled: true, probe: null })).toBe('unprobed');
  });

  it('探测成功且可用判定为可用', () => {
    expect(
      resolveCapabilityAvailability({
        enabled: true,
        probe: { ok: true, available: true },
      }),
    ).toBe('available');
  });

  it('探测成功但不可用判定为不可用', () => {
    expect(
      resolveCapabilityAvailability({
        enabled: true,
        probe: { ok: true, available: false, reason: '端点不支持' },
      }),
    ).toBe('unavailable');
  });

  it('探测失败判定为探测失败', () => {
    expect(
      resolveCapabilityAvailability({
        enabled: true,
        probe: { ok: false, reason: '网络超时' },
      }),
    ).toBe('probe_failed');
  });

  it('探测成功但没有结论按探测失败处理，不当作可用', () => {
    expect(
      resolveCapabilityAvailability({
        enabled: true,
        probe: { ok: true },
      }),
    ).toBe('probe_failed');
  });
});

describe('能力消费者策略', () => {
  it('可用：使用能力本体', () => {
    const plan = planCapabilityConsumption('available');
    expect(plan).toMatchObject({
      usable: true,
      action: 'use',
      backend: 'capability',
      probePolicy: 'none',
      reportDisabled: false,
      reportUnknown: false,
    });
  });

  it('不可用：跳过并允许展示为禁用', () => {
    const plan = planCapabilityConsumption('unavailable');
    expect(plan).toMatchObject({
      usable: false,
      action: 'skip',
      backend: 'fallback',
      probePolicy: 'none',
      reportDisabled: true,
      reportUnknown: false,
    });
  });

  it('未探测：不当作可用，也不误报禁用', () => {
    const plan = planCapabilityConsumption('unprobed');
    expect(plan).toMatchObject({
      usable: false,
      action: 'probe',
      backend: 'fallback',
      probePolicy: 'lazy',
      reportDisabled: false,
      reportUnknown: true,
    });
  });

  it('探测失败：走保守回退，不当作可用，也不误报禁用', () => {
    const plan = planCapabilityConsumption('probe_failed');
    expect(plan).toMatchObject({
      usable: false,
      action: 'degrade',
      backend: 'fallback',
      probePolicy: 'retry',
      reportDisabled: false,
      reportUnknown: true,
    });
  });
});

describe('消费者回退执行', () => {
  const choices = {
    useCapability: () => 'capability',
    useFallback: () => 'fallback',
    probe: () => 'probe',
  };

  it('可用时走能力本体', () => {
    expect(runCapabilityWithFallback('available', choices)).toBe('capability');
  });

  it('不可用时走回退', () => {
    expect(runCapabilityWithFallback('unavailable', choices)).toBe('fallback');
  });

  it('未探测时优先探测', () => {
    expect(runCapabilityWithFallback('unprobed', choices)).toBe('probe');
  });

  it('探测失败时走回退且不重复探测', () => {
    expect(runCapabilityWithFallback('probe_failed', choices)).toBe('fallback');
  });

  it('未提供探测时回退到保守路径', () => {
    expect(
      runCapabilityWithFallback('unprobed', {
        useCapability: choices.useCapability,
        useFallback: choices.useFallback,
      }),
    ).toBe('fallback');
  });
});
