/**
 * planHandoffCore 单测：交接包字段完整性与未批准计划的交接标注。
 */
import { buildPlanHandoff } from '../planHandoffCore';
import { createPlanState, type PlanState } from '../planStateCore';

/** 构造指定阶段的状态 */
function stateAt(phase: PlanState['phase'], approvedBy?: string): PlanState {
  const base = createPlanState('plan-1', 1000);
  return approvedBy ? { ...base, phase, approvedBy } : { ...base, phase };
}

describe('buildPlanHandoff · 字段完整性', () => {
  it('交接包包含计划 id、阶段、摘要、待办与校验信息', () => {
    const packageResult = buildPlanHandoff(stateAt('executing', 'user-1'), {
      summary: '交付隔离执行与计划门能力',
      todos: [
        { id: 'todo-1', content: '补齐单测', status: 'pending' },
        { id: 'todo-2', content: '接线到主流程', status: 'completed' },
      ],
      verification: { checklist: ['jest 全绿', 'typecheck 通过'], notes: '需实机复验' },
      targetSessionId: 'session-2',
      now: 7000,
    });

    expect(packageResult.planId).toBe('plan-1');
    expect(packageResult.phase).toBe('executing');
    expect(packageResult.summary).toBe('交付隔离执行与计划门能力');
    expect(packageResult.todos).toHaveLength(2);
    expect(packageResult.verification.checklist).toEqual(['jest 全绿', 'typecheck 通过']);
    expect(packageResult.verification.notes).toBe('需实机复验');
    expect(packageResult.approved).toBe(true);
    expect(packageResult.approvedBy).toBe('user-1');
    expect(packageResult.createdAt).toBe(7000);
    expect(packageResult.targetSessionId).toBe('session-2');
  });

  it('文本形态包含阶段、摘要、待办与校验信息', () => {
    const packageResult = buildPlanHandoff(stateAt('approved', 'user-1'), {
      summary: '摘要正文',
      todos: [{ content: '待办一' }],
      verification: { checklist: ['校验一'] },
    });

    expect(packageResult.text).toContain('plan-1');
    expect(packageResult.text).toContain('approved');
    expect(packageResult.text).toContain('摘要正文');
    expect(packageResult.text).toContain('待办一');
    expect(packageResult.text).toContain('校验一');
  });

  it('缺省输入时以空摘要与空待办兜底', () => {
    const packageResult = buildPlanHandoff(stateAt('draft'));
    expect(packageResult.summary).toBe('');
    expect(packageResult.todos).toEqual([]);
    expect(packageResult.verification.checklist).toEqual([]);
    expect(packageResult.approved).toBe(false);
  });
});

describe('buildPlanHandoff · 未批准计划', () => {
  it('草稿态交接标注为未批准且提示不得直接执行', () => {
    const packageResult = buildPlanHandoff(stateAt('draft'), { summary: '草稿摘要' });
    expect(packageResult.approved).toBe(false);
    expect(packageResult.text).toContain('未批准');
    expect(packageResult.text).toContain('草稿摘要');
  });

  it('待审批态交接同样标注为未批准', () => {
    const packageResult = buildPlanHandoff(stateAt('pending_approval'));
    expect(packageResult.approved).toBe(false);
    expect(packageResult.text).toContain('未批准');
  });

  it('已驳回态交接标注为未批准', () => {
    const packageResult = buildPlanHandoff(stateAt('rejected'));
    expect(packageResult.approved).toBe(false);
  });
});
