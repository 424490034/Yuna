/**
 * planAutosaveCore 单测：自动保存记录的版本递增与摘要指纹。
 */
import { createPlanAutosave, type PlanSnapshot } from '../planAutosaveCore';
import { createPlanState, type PlanState } from '../planStateCore';

/** 构造计划快照 */
function snapshotOf(title: string): PlanSnapshot {
  return {
    title,
    goal: '交付可复现的执行能力',
    content: `# ${title}\n\n步骤一\n步骤二`,
    todos: [{ id: 'todo-1', content: '补齐单测', status: 'pending' }],
  };
}

/** 构造处于草稿阶段的状态 */
function draftState(): PlanState {
  return createPlanState('plan-1', 1000);
}

describe('createPlanAutosave', () => {
  it('返回带序号与时间的自动保存记录', () => {
    const record = createPlanAutosave(draftState(), snapshotOf('计划A'), { now: 5000 });
    expect(record.planId).toBe('plan-1');
    expect(record.version).toBe(1);
    expect(record.savedAt).toBe(5000);
    expect(record.phase).toBe('draft');
    expect(record.snapshot.title).toBe('计划A');
    expect(record.digest).toHaveLength(64);
  });

  it('不落库：记录仅承载快照与元信息', () => {
    const record = createPlanAutosave(draftState(), snapshotOf('计划A'), { now: 5000 });
    expect(Object.keys(record).sort()).toEqual(
      ['changed', 'digest', 'phase', 'planId', 'savedAt', 'snapshot', 'version'].sort(),
    );
  });

  it('同一状态重复保存生成新版本', () => {
    const first = createPlanAutosave(draftState(), snapshotOf('计划A'), { now: 1 });
    const second = createPlanAutosave(draftState(), snapshotOf('计划A'), { previous: first, now: 2 });
    const third = createPlanAutosave(draftState(), snapshotOf('计划A'), { previous: second, now: 3 });

    expect(first.version).toBe(1);
    expect(second.version).toBe(2);
    expect(third.version).toBe(3);
  });

  it('内容未变化时标记为未变更但版本仍递增', () => {
    const first = createPlanAutosave(draftState(), snapshotOf('计划A'), { now: 1 });
    const second = createPlanAutosave(draftState(), snapshotOf('计划A'), { previous: first, now: 2 });
    expect(second.changed).toBe(false);
    expect(second.version).toBeGreaterThan(first.version);
  });

  it('内容变化时标记为已变更', () => {
    const first = createPlanAutosave(draftState(), snapshotOf('计划A'), { now: 1 });
    const second = createPlanAutosave(draftState(), snapshotOf('计划B'), { previous: first, now: 2 });
    expect(second.changed).toBe(true);
    expect(second.digest).not.toBe(first.digest);
  });

  it('未提供历史记录时从指定版本号递增', () => {
    const record = createPlanAutosave(draftState(), snapshotOf('计划A'), { version: 7, now: 1 });
    expect(record.version).toBe(8);
  });

  it('阶段变化时记录当前阶段', () => {
    const state: PlanState = { ...draftState(), phase: 'approved', approvedBy: 'user-1' };
    const record = createPlanAutosave(state, snapshotOf('计划A'), { now: 1 });
    expect(record.phase).toBe('approved');
  });
});
