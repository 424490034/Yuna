import {
  resolveWaitAgentTimeoutMs,
  WAIT_AGENT_DEFAULT_TIMEOUT_MS,
  WAIT_AGENT_MAX_TIMEOUT_MS,
} from '../subagentWaitCore';

describe('resolveWaitAgentTimeoutMs', () => {
  it('缺省取 5 分钟', () => {
    expect(resolveWaitAgentTimeoutMs()).toBe(WAIT_AGENT_DEFAULT_TIMEOUT_MS);
    expect(resolveWaitAgentTimeoutMs(Number.NaN)).toBe(WAIT_AGENT_DEFAULT_TIMEOUT_MS);
  });

  it('小数向下取整，最小 1ms', () => {
    expect(resolveWaitAgentTimeoutMs(12.9)).toBe(12);
    expect(resolveWaitAgentTimeoutMs(0)).toBe(1);
    expect(resolveWaitAgentTimeoutMs(-5)).toBe(1);
  });

  it('超过 30 分钟钳制到最大值', () => {
    expect(resolveWaitAgentTimeoutMs(WAIT_AGENT_MAX_TIMEOUT_MS + 1)).toBe(WAIT_AGENT_MAX_TIMEOUT_MS);
  });
});
