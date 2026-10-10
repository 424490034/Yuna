/**
 * @jest-environment node
 */
// info reconnectStormGuardCore 单元测试
// info 覆盖：滑动窗口计数、成功重连不清零、熔断触发与解除

import {
  createReconnectStormState,
  isStormTripped,
  recordCrashAndCheck,
  resetReconnectStormState,
  RECONNECT_STORM_BURST_LIMIT,
  RECONNECT_STORM_WINDOW_MS,
} from '../reconnectStormGuardCore';

describe('recordCrashAndCheck 滑动窗口判定', () => {
  it('窗口内少量失联允许重连', () => {
    const state = createReconnectStormState();
    const v = recordCrashAndCheck(state, 1000);
    expect(v.allowed).toBe(true);
    expect(v.recentCount).toBe(1);
  });

  it('达到熔断阈值前允许，超过即熔断', () => {
    const state = createReconnectStormState();
    for (let i = 0; i < RECONNECT_STORM_BURST_LIMIT; i += 1) {
      const v = recordCrashAndCheck(state, 1000 + i * 1000);
      if (i < RECONNECT_STORM_BURST_LIMIT - 1) {
        expect(v.allowed).toBe(true);
      } else {
        expect(v.allowed).toBe(true);
      }
    }
    // info 超过阈值的那一次触发熔断
    const v = recordCrashAndCheck(state, 1000 + RECONNECT_STORM_BURST_LIMIT * 1000);
    expect(v.allowed).toBe(false);
    expect(v.recentCount).toBe(RECONNECT_STORM_BURST_LIMIT + 1);
  });

  it('旧事件滑出窗口后计数老化（单次瞬态失败保持廉价）', () => {
    const state = createReconnectStormState();
    for (let i = 0; i < RECONNECT_STORM_BURST_LIMIT; i += 1) {
      recordCrashAndCheck(state, i * 1000);
    }
    // info 窗口外的时间点：早期事件全部老化
    const v = recordCrashAndCheck(state, RECONNECT_STORM_WINDOW_MS + 10_000);
    expect(v.allowed).toBe(true);
    expect(v.recentCount).toBe(1);
  });
});

describe('isStormTripped 熔断状态查询', () => {
  it('未超阈值不熔断', () => {
    const state = createReconnectStormState();
    recordCrashAndCheck(state, 0);
    expect(isStormTripped(state, 1000)).toBe(false);
  });

  it('窗口内达到阈值即视为熔断', () => {
    const state = createReconnectStormState();
    for (let i = 0; i < RECONNECT_STORM_BURST_LIMIT; i += 1) {
      recordCrashAndCheck(state, i * 100);
    }
    expect(isStormTripped(state, 1000)).toBe(true);
  });
});

describe('resetReconnectStormState 手动解除', () => {
  it('重置后重新允许重连', () => {
    const state = createReconnectStormState();
    for (let i = 0; i < RECONNECT_STORM_BURST_LIMIT + 1; i += 1) {
      recordCrashAndCheck(state, i * 100);
    }
    expect(isStormTripped(state, 1000)).toBe(true);
    resetReconnectStormState(state);
    const v = recordCrashAndCheck(state, 2000);
    expect(v.allowed).toBe(true);
    expect(v.recentCount).toBe(1);
  });
});
