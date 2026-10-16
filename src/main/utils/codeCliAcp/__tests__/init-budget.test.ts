// info init-budget 测试：冷/稳态预算判定 + env 覆盖 + 不可判定回退

import {
  computeInitBudget,
  COLD_START_INIT_TIMEOUT_MS,
  STEADY_STATE_INIT_TIMEOUT_MS,
} from '../init-budget';

describe('computeInitBudget', () => {
  // info 直启（非 npx）走稳态
  it('直启 CLI 走稳态预算', () => {
    expect(computeInitBudget({ command: 'kimi', args: ['acp'] })).toEqual({
      timeoutMs: STEADY_STATE_INIT_TIMEOUT_MS,
      coldStart: false,
    });
  });

  // info npx 包未缓存（首装）走冷启动
  it('npx 未缓存走冷启动预算', () => {
    const budget = computeInitBudget(
      { command: 'npx', args: ['-y', 'pi-acp@0.0.34'] },
      { isNpxPackageCached: () => false },
    );
    expect(budget).toEqual({ timeoutMs: COLD_START_INIT_TIMEOUT_MS, coldStart: true });
  });

  // info npx 包已缓存走稳态
  it('npx 已缓存走稳态预算', () => {
    const budget = computeInitBudget(
      { command: 'npx', args: ['-y', 'pi-acp@0.0.34'] },
      { isNpxPackageCached: () => true },
    );
    expect(budget).toEqual({ timeoutMs: STEADY_STATE_INIT_TIMEOUT_MS, coldStart: false });
  });

  // info 不可判定不作首装证据 → 稳态
  it('npx 缓存不可判定走稳态预算', () => {
    const budget = computeInitBudget(
      { command: 'npx', args: ['-y', 'pi-acp@0.0.34'] },
      { isNpxPackageCached: () => undefined },
    );
    expect(budget).toEqual({ timeoutMs: STEADY_STATE_INIT_TIMEOUT_MS, coldStart: false });
  });

  // info env 覆盖冷启动预算
  it('env 覆盖冷启动预算', () => {
    const budget = computeInitBudget(
      { command: 'npx', args: ['-y', 'x'] },
      { isNpxPackageCached: () => false, env: { YUAN_ACP_INIT_TIMEOUT_MS: '900000' } },
    );
    expect(budget.timeoutMs).toBe(900_000);
    expect(budget.coldStart).toBe(true);
  });

  // info env 非法/零值回退默认
  it('env 非法值回退默认冷启动预算', () => {
    expect(
      computeInitBudget(
        { command: 'npx', args: ['-y', 'x'] },
        { isNpxPackageCached: () => false, env: { YUAN_ACP_INIT_TIMEOUT_MS: 'soon' } },
      ).timeoutMs,
    ).toBe(COLD_START_INIT_TIMEOUT_MS);
    expect(
      computeInitBudget(
        { command: 'npx', args: ['-y', 'x'] },
        { isNpxPackageCached: () => false, env: { YUAN_ACP_INIT_TIMEOUT_MS: '0' } },
      ).timeoutMs,
    ).toBe(COLD_START_INIT_TIMEOUT_MS);
  });
});
