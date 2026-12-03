// info 本地模型网关降级状态机单测

import {
  LocalGatewayFailoverState,
  type LocalGatewayFailoverOptions,
} from '../localGatewayFailover';

// info 构造降级参数
function makeOptions(
  patch: Partial<LocalGatewayFailoverOptions> = {},
): LocalGatewayFailoverOptions {
  return {
    errorThreshold: 3,
    cooldownMs: 60_000,
    disableProviderOnFailover: true,
    ...patch,
  };
}

// info 连续错误计数
describe('LocalGatewayFailoverState consecutive errors', () => {
  it('increments below the threshold without degrading', () => {
    const state = new LocalGatewayFailoverState(makeOptions());
    expect(state.recordFailure('p1', 1_000)).toEqual({
      degraded: false,
      cooldownUntil: 0,
    });
    expect(state.getProviderState('p1')).toEqual({
      consecutiveErrors: 1,
      cooldownUntil: 0,
    });
  });

  it('degrades and cools down when the threshold is reached', () => {
    const state = new LocalGatewayFailoverState(makeOptions());
    state.recordFailure('p1', 1_000);
    state.recordFailure('p1', 2_000);
    expect(state.recordFailure('p1', 3_000)).toEqual({
      degraded: true,
      cooldownUntil: 63_000,
    });
    expect(state.getProviderState('p1')).toEqual({
      consecutiveErrors: 0,
      cooldownUntil: 63_000,
    });
  });

  it('does not cool down when disabling is disabled', () => {
    const state = new LocalGatewayFailoverState(
      makeOptions({ disableProviderOnFailover: false }),
    );
    state.recordFailure('p1', 1_000);
    state.recordFailure('p1', 2_000);
    expect(state.recordFailure('p1', 3_000)).toEqual({
      degraded: true,
      cooldownUntil: 0,
    });
    expect(state.isCoolingDown('p1', 3_001)).toBe(false);
  });
});

// info 成功与冷却
describe('LocalGatewayFailoverState success and cooldown', () => {
  it('clears consecutive errors and cooldown on success', () => {
    const state = new LocalGatewayFailoverState(makeOptions());
    state.recordFailure('p1', 1_000);
    state.recordSuccess('p1');
    expect(state.getProviderState('p1')).toEqual({
      consecutiveErrors: 0,
      cooldownUntil: 0,
    });
  });

  it('reports cooling down only before the deadline', () => {
    const state = new LocalGatewayFailoverState(makeOptions({ errorThreshold: 1 }));
    state.recordFailure('p1', 1_000);
    expect(state.isCoolingDown('p1', 1_001)).toBe(true);
    expect(state.isCoolingDown('p1', 61_000)).toBe(false);
  });

  it('normalizes expired cooldown in snapshots', () => {
    const state = new LocalGatewayFailoverState(makeOptions({ errorThreshold: 1 }));
    state.recordFailure('p1', 1_000);
    expect(state.snapshot(2_000)).toEqual({
      p1: { consecutiveErrors: 0, cooldownUntil: 61_000 },
    });
    expect(state.snapshot(62_000)).toEqual({
      p1: { consecutiveErrors: 0, cooldownUntil: 0 },
    });
  });

  it('resets a provider manually', () => {
    const state = new LocalGatewayFailoverState(makeOptions({ errorThreshold: 1 }));
    state.recordFailure('p1', 1_000);
    state.reset('p1');
    expect(state.isCoolingDown('p1', 1_001)).toBe(false);
    expect(state.getProviderState('p1')).toEqual({
      consecutiveErrors: 0,
      cooldownUntil: 0,
    });
  });
});
