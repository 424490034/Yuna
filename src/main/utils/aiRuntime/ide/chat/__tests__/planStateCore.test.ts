/**
 * planStateCore 单测：计划阶段状态机的合法迁移与非法迁移拦截。
 */
import { createPlanState, transitionPlan, type PlanState } from '../planStateCore';

/** 构造指定阶段的状态 */
function stateAt(phase: PlanState['phase'], approvedBy?: string): PlanState {
  const base = createPlanState('plan-1', 1000);
  return approvedBy ? { ...base, phase, approvedBy } : { ...base, phase };
}

describe('createPlanState', () => {
  it('初始阶段为草稿且带更新时间', () => {
    const state = createPlanState('plan-1', 1234);
    expect(state.phase).toBe('draft');
    expect(state.planId).toBe('plan-1');
    expect(state.updatedAt).toBe(1234);
    expect(state.approvedBy).toBeUndefined();
  });

  it('未传时间时使用当前时间戳', () => {
    const before = Date.now();
    const state = createPlanState('plan-1');
    expect(state.updatedAt).toBeGreaterThanOrEqual(before);
  });
});

describe('transitionPlan · 合法迁移', () => {
  it('草稿 → 待审批 → 已批准 → 执行中 → 已完成', () => {
    const draft = createPlanState('plan-1', 1);
    const pending = transitionPlan(draft, 'pending_approval', { now: 2 });
    expect(pending.ok).toBe(true);
    expect(pending.state.phase).toBe('pending_approval');

    const approved = transitionPlan(pending.state, 'approved', { approvedBy: 'user-1', now: 3 });
    expect(approved.ok).toBe(true);
    expect(approved.state.phase).toBe('approved');
    expect(approved.state.approvedBy).toBe('user-1');

    const executing = transitionPlan(approved.state, 'executing', { now: 4 });
    expect(executing.ok).toBe(true);
    expect(executing.state.phase).toBe('executing');
    expect(executing.state.approvedBy).toBe('user-1');

    const completed = transitionPlan(executing.state, 'completed', { now: 5 });
    expect(completed.ok).toBe(true);
    expect(completed.state.phase).toBe('completed');
  });

  it('待审批 → 已驳回', () => {
    const result = transitionPlan(stateAt('pending_approval'), 'rejected', { now: 9 });
    expect(result.ok).toBe(true);
    expect(result.state.phase).toBe('rejected');
  });

  it('迁移后更新时间取上下文时间', () => {
    const result = transitionPlan(stateAt('draft'), 'pending_approval', { now: 4242 });
    expect(result.state.updatedAt).toBe(4242);
  });
});

describe('transitionPlan · 非法迁移', () => {
  it('草稿不可直接进入执行态', () => {
    const result = transitionPlan(stateAt('draft'), 'executing', { now: 2 });
    expect(result.ok).toBe(false);
    expect(result.reason).toBeTruthy();
    expect(result.state.phase).toBe('draft');
  });

  it('草稿不可直接进入已批准态', () => {
    const result = transitionPlan(stateAt('draft'), 'approved', { approvedBy: 'user-1' });
    expect(result.ok).toBe(false);
    expect(result.state.phase).toBe('draft');
  });

  it('同阶段迁移被拒绝', () => {
    const result = transitionPlan(stateAt('draft'), 'draft');
    expect(result.ok).toBe(false);
    expect(result.state.phase).toBe('draft');
  });

  it('终态不可再迁移', () => {
    expect(transitionPlan(stateAt('completed'), 'executing').ok).toBe(false);
    expect(transitionPlan(stateAt('rejected'), 'pending_approval').ok).toBe(false);
  });

  it('批准缺少批准主体时被拒绝', () => {
    const result = transitionPlan(stateAt('pending_approval'), 'approved', { approvedBy: '  ' });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('批准');
    expect(result.state.phase).toBe('pending_approval');
  });

  it('非法迁移不抛异常', () => {
    expect(() => transitionPlan(stateAt('draft'), 'completed')).not.toThrow();
  });
});
