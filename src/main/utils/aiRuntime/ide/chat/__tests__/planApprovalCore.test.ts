/**
 * planApprovalCore 单测：审批放行门——未批准计划不可进入执行态。
 */
import { isPlanApproved, resolvePlanApproval } from '../planApprovalCore';
import { createPlanState, transitionPlan, type PlanState } from '../planStateCore';

/** 构造处于待审批阶段的状态 */
function pendingState(): PlanState {
  const draft = createPlanState('plan-1', 1000);
  const pending = transitionPlan(draft, 'pending_approval', { now: 1001 });
  return pending.state;
}

/** 构造处于草稿阶段的状态 */
function draftState(): PlanState {
  return createPlanState('plan-1', 1000);
}

describe('resolvePlanApproval · 批准', () => {
  it('待审批态批准后进入已批准态并记录批准主体', () => {
    const result = resolvePlanApproval(pendingState(), { approved: true, approvedBy: 'user-1', now: 2000 });
    expect(result.ok).toBe(true);
    expect(result.state.phase).toBe('approved');
    expect(result.state.approvedBy).toBe('user-1');
    expect(result.state.updatedAt).toBe(2000);
  });

  it('批准缺少主体时被拒绝', () => {
    const result = resolvePlanApproval(pendingState(), { approved: true });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('批准');
    expect(result.state.phase).toBe('pending_approval');
  });

  it('非待审批态拒绝审批处理', () => {
    const result = resolvePlanApproval(draftState(), { approved: true, approvedBy: 'user-1' });
    expect(result.ok).toBe(false);
    expect(result.reason).toBeTruthy();
    expect(result.state.phase).toBe('draft');
  });
});

describe('resolvePlanApproval · 驳回', () => {
  it('待审批态驳回后进入已驳回态', () => {
    const result = resolvePlanApproval(pendingState(), { approved: false, now: 3000 });
    expect(result.ok).toBe(true);
    expect(result.state.phase).toBe('rejected');
  });

  it('非待审批态驳回同样被拒绝', () => {
    const result = resolvePlanApproval(draftState(), { approved: false });
    expect(result.ok).toBe(false);
    expect(result.state.phase).toBe('draft');
  });
});

describe('resolvePlanApproval · 未批准不可进入执行态', () => {
  it('草稿态计划无法通过审批链进入执行态', () => {
    const approval = resolvePlanApproval(draftState(), { approved: true, approvedBy: 'user-1' });
    expect(approval.ok).toBe(false);

    const execution = transitionPlan(draftState(), 'executing', { now: 10 });
    expect(execution.ok).toBe(false);
    expect(execution.state.phase).toBe('draft');
  });

  it('已批准态方可进入执行态', () => {
    const approved = resolvePlanApproval(pendingState(), { approved: true, approvedBy: 'user-1' });
    const execution = transitionPlan(approved.state, 'executing', { now: 20 });
    expect(execution.ok).toBe(true);
    expect(execution.state.phase).toBe('executing');
  });
});

describe('isPlanApproved', () => {
  it('仅已批准、执行中、已完成视为已批准', () => {
    expect(isPlanApproved(draftState())).toBe(false);
    expect(isPlanApproved({ ...draftState(), phase: 'pending_approval' })).toBe(false);
    expect(isPlanApproved({ ...draftState(), phase: 'approved' })).toBe(true);
    expect(isPlanApproved({ ...draftState(), phase: 'executing' })).toBe(true);
    expect(isPlanApproved({ ...draftState(), phase: 'completed' })).toBe(true);
    expect(isPlanApproved({ ...draftState(), phase: 'rejected' })).toBe(false);
  });
});
