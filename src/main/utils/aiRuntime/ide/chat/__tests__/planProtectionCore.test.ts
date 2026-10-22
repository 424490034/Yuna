/**
 * planProtectionCore 单测：执行期计划不可被工具改写；其它阶段的放行口径。
 */
import {
  classifyPlanMutation,
  guardPlanMutation,
  type PlanMutationKind,
} from '../planProtectionCore';
import { createPlanState, type PlanState } from '../planStateCore';

/** 构造指定阶段的状态 */
function stateAt(phase: PlanState['phase']): PlanState {
  return { ...createPlanState('plan-1', 1000), phase };
}

describe('guardPlanMutation · 执行期保护', () => {
  it('执行态拒绝任何改写计划的工具调用', () => {
    const kinds: PlanMutationKind[] = ['edit_draft', 'submit_draft', 'rewrite_plan', 'revoke_approval'];
    for (const kind of kinds) {
      const result = guardPlanMutation(stateAt('executing'), { kind });
      expect(result.allowed).toBe(false);
      expect(result.reason).toBeTruthy();
    }
  });

  it('执行态放行与计划无关的操作', () => {
    const result = guardPlanMutation(stateAt('executing'), { kind: 'none', toolName: 'read_file' });
    expect(result.allowed).toBe(true);
  });

  it('执行态改写其它计划的调用不拦截', () => {
    const result = guardPlanMutation(stateAt('executing'), {
      kind: 'rewrite_plan',
      planId: 'plan-other',
    });
    expect(result.allowed).toBe(true);
  });
});

describe('guardPlanMutation · 其它阶段', () => {
  it('待审批态允许编辑草稿', () => {
    const result = guardPlanMutation(stateAt('pending_approval'), { kind: 'edit_draft' });
    expect(result.allowed).toBe(true);
  });

  it('草稿态允许编辑草稿', () => {
    const result = guardPlanMutation(stateAt('draft'), { kind: 'edit_draft' });
    expect(result.allowed).toBe(true);
  });

  it('草稿态撤销批准被拒绝', () => {
    const result = guardPlanMutation(stateAt('draft'), { kind: 'revoke_approval' });
    expect(result.allowed).toBe(false);
    expect(result.reason).toBeTruthy();
  });

  it('已批准态允许撤销批准', () => {
    const result = guardPlanMutation(stateAt('approved'), { kind: 'revoke_approval' });
    expect(result.allowed).toBe(true);
  });

  it('已批准态改写计划被拒绝并提示先撤销批准', () => {
    const result = guardPlanMutation(stateAt('approved'), { kind: 'rewrite_plan' });
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain('撤销');
  });

  it('已完成与已驳回阶段拒绝改写', () => {
    expect(guardPlanMutation(stateAt('completed'), { kind: 'rewrite_plan' }).allowed).toBe(false);
    expect(guardPlanMutation(stateAt('rejected'), { kind: 'rewrite_plan' }).allowed).toBe(false);
  });
});

describe('classifyPlanMutation', () => {
  it('按工具名识别计划改写动作', () => {
    expect(classifyPlanMutation('plan_submit_draft')).toBe('submit_draft');
    expect(classifyPlanMutation('plan_edit_draft')).toBe('edit_draft');
    expect(classifyPlanMutation('plan_revoke_approval')).toBe('revoke_approval');
    expect(classifyPlanMutation('plan_rewrite')).toBe('rewrite_plan');
    expect(classifyPlanMutation('read_file')).toBe('none');
    expect(classifyPlanMutation('')).toBe('none');
  });
});
