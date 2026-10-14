// info SuspendController 测试：turnActive 门禁 / 空闲超时挂起 / bumpActivity / 单锁防重入 / 事件

import { createSuspendController } from '../suspend';

// info 构造依赖（可编程 kill/wake + 状态记录）
function makeDeps(idleTtlMs: number, opts?: { pendingPermissions?: () => boolean }) {
  const states: string[] = [];
  let killCount = 0;
  let wakeCount = 0;
  const deps = {
    idleTtlMs,
    kill: jest.fn(async () => {
      killCount += 1;
    }),
    wake: jest.fn(async () => {
      wakeCount += 1;
    }),
    hasPendingPermissions: opts?.pendingPermissions ?? (() => false),
    onStateChange: (s: string) => states.push(s),
  };
  return { deps, states, getKillCount: () => killCount, getWakeCount: () => wakeCount };
}

describe('createSuspendController', () => {
  // info 回合中绝不挂起（turnActive 门禁）
  it('turnActive 期间 tick 不挂起', async () => {
    const { deps } = makeDeps(1_000);
    const ctrl = createSuspendController(deps);
    ctrl.notifyTurnStart();
    // info 空闲远超阈值
    const result = await ctrl.tick(Date.now() + 60_000);
    expect(result).toBe('kept');
    expect(deps.kill).not.toHaveBeenCalled();
  });

  // info 空闲超时且无回合 → 挂起并推送 dormant
  it('空闲超时挂起并推送 dormant', async () => {
    const { deps, states } = makeDeps(1_000);
    const ctrl = createSuspendController(deps);
    const result = await ctrl.tick(Date.now() + 2_000);
    expect(result).toBe('suspended');
    expect(deps.kill).toHaveBeenCalledTimes(1);
    expect(states).toContain('dormant');
    expect(ctrl.isDormant()).toBe(true);
  });

  // info 权限等待期间不挂起（等待审批不计空闲）
  it('有挂起权限时 tick 不挂起', async () => {
    const { deps } = makeDeps(1_000, { pendingPermissions: () => true });
    const ctrl = createSuspendController(deps);
    const result = await ctrl.tick(Date.now() + 60_000);
    expect(result).toBe('kept');
    expect(deps.kill).not.toHaveBeenCalled();
  });

  // info bumpActivity 重置计时：交互后立即 tick 不挂起
  it('bumpActivity 后空闲计时重置', async () => {
    const { deps } = makeDeps(1_000);
    const ctrl = createSuspendController(deps);
    // info 基准活动时间
    const base = Date.now();
    ctrl.bumpActivity();
    const result = await ctrl.tick(base + 500);
    expect(result).toBe('kept');
  });

  // info 单锁防重入：挂起进行中重复 tick 不二次 kill
  it('挂起中重复 tick 不二次 kill（单锁）', async () => {
    // info kill 延迟挂起，制造并发窗口（对象包装防 TS 控制流收窄）
    const gate: { release: () => void } = { release: () => undefined };
    const killGate = new Promise<void>((resolve) => {
      gate.release = resolve;
    });
    const states: string[] = [];
    const ctrl = createSuspendController({
      idleTtlMs: 1_000,
      kill: () => killGate,
      wake: async () => undefined,
      hasPendingPermissions: () => false,
      onStateChange: (s) => states.push(s),
    });
    const first = ctrl.tick(Date.now() + 60_000);
    const second = await ctrl.tick(Date.now() + 60_000);
    expect(second).toBe('kept');
    gate.release();
    await expect(first).resolves.toBe('suspended');
  });

  // info 已挂起后 tick 保持 kept（状态门禁）
  it('dormant 后 tick 保持 kept', async () => {
    const { deps } = makeDeps(1_000);
    const ctrl = createSuspendController(deps);
    await ctrl.tick(Date.now() + 2_000);
    expect(ctrl.isDormant()).toBe(true);
    const result = await ctrl.tick(Date.now() + 60_000);
    expect(result).toBe('kept');
    expect(deps.kill).toHaveBeenCalledTimes(1);
  });
});
