/**
 * teamCore 单测 — DAG 拓扑排序 + 就绪集推进 + 状态机转移
 *
 * 纯逻辑无 Electron/Node 依赖，覆盖：
 * - 拓扑排序（线性/分支/环检测/未知依赖剔除）
 * - 就绪集（依赖全 completed 才就绪；failed/取消不动其他任务）
 * - 状态机转移合法性
 * - 修订任务 diff（added/removed/kept）
 */
import {
  topoSortTasks,
  computeReadyTasks,
  isTerminalPhase,
  canTransitionPhase,
  diffRevisionTasks,
  type TeamCoreTask,
} from './teamCore';

/** 构造测试任务（缺省字段兜底） */
function makeTask(partial: Partial<TeamCoreTask> & { id: string }): TeamCoreTask {
  return {
    expertId: `expert-${partial.id}`,
    expertName: `专家${partial.id}`,
    roleType: 'custom',
    description: `任务${partial.id}`,
    status: 'pending',
    dependencies: [],
    ...partial,
  };
}

describe('topoSortTasks', () => {
  it('线性依赖按序输出', () => {
    const tasks = [
      makeTask({ id: 't3', dependencies: ['t2'] }),
      makeTask({ id: 't1' }),
      makeTask({ id: 't2', dependencies: ['t1'] }),
    ];
    expect(topoSortTasks(tasks).map((t) => t.id)).toEqual(['t1', 't2', 't3']);
  });

  it('无依赖任务排在最前（就绪优先）', () => {
    const tasks = [
      makeTask({ id: 'a', dependencies: ['b'] }),
      makeTask({ id: 'b' }),
      makeTask({ id: 'c' }),
    ];
    const order = topoSortTasks(tasks).map((t) => t.id);
    expect(order.slice(0, 2).sort()).toEqual(['b', 'c']);
    expect(order[2]).toBe('a');
  });

  it('环形依赖剔除环内任务', () => {
    const tasks = [
      makeTask({ id: 'x', dependencies: ['y'] }),
      makeTask({ id: 'y', dependencies: ['x'] }),
      makeTask({ id: 'z' }),
    ];
    const order = topoSortTasks(tasks).map((t) => t.id);
    expect(order).toEqual(['z']);
  });

  it('未知依赖剔除（防悬空阻塞）', () => {
    const tasks = [makeTask({ id: 'a', dependencies: ['ghost'] })];
    expect(topoSortTasks(tasks).map((t) => t.id)).toEqual(['a']);
  });
});

describe('computeReadyTasks', () => {
  it('全部 pending 依赖的任务未完成时不就绪', () => {
    const tasks = [
      makeTask({ id: 'a' }),
      makeTask({ id: 'b', dependencies: ['a'] }),
    ];
    const ready = computeReadyTasks(tasks);
    expect(ready.map((t) => t.id)).toEqual(['a']);
  });

  it('依赖全部 completed 后任务就绪', () => {
    const tasks = [
      makeTask({ id: 'a', status: 'completed' }),
      makeTask({ id: 'b', dependencies: ['a'] }),
    ];
    expect(computeReadyTasks(tasks).map((t) => t.id)).toEqual(['b']);
  });

  it('依赖 failed 的任务永不就绪（不自动失败）', () => {
    const tasks = [
      makeTask({ id: 'a', status: 'failed' }),
      makeTask({ id: 'b', dependencies: ['a'] },
      ),
    ];
    expect(computeReadyTasks(tasks)).toEqual([]);
  });

  it('依赖 revision（升级兜底终态）视同已满足，下游任务就绪', () => {
    const tasks = [
      makeTask({ id: 'a', status: 'revision' }),
      makeTask({ id: 'b', dependencies: ['a'] }),
    ];
    expect(computeReadyTasks(tasks).map((t) => t.id)).toEqual(['b']);
  });

  it('in_progress/completed 任务不重复就绪', () => {
    const tasks = [
      makeTask({ id: 'a', status: 'in_progress' }),
      makeTask({ id: 'b', status: 'completed' }),
    ];
    expect(computeReadyTasks(tasks)).toEqual([]);
  });
});

describe('状态机转移', () => {
  it('isTerminalPhase 仅 cancelled 为终态', () => {
    expect(isTerminalPhase('cancelled')).toBe(true);
    expect(isTerminalPhase('delivering')).toBe(false);
    expect(isTerminalPhase('executing')).toBe(false);
  });

  it('合法线性推进', () => {
    expect(canTransitionPhase('researching', 'planning')).toBe(true);
    expect(canTransitionPhase('planning', 'preflight')).toBe(true);
    expect(canTransitionPhase('preflight', 'proposing')).toBe(true);
    expect(canTransitionPhase('proposing', 'executing')).toBe(true);
    expect(canTransitionPhase('executing', 'reviewing')).toBe(true);
    expect(canTransitionPhase('reviewing', 'synthesizing')).toBe(true);
    expect(canTransitionPhase('synthesizing', 'delivering')).toBe(true);
  });

  it('允许跳过 preflight', () => {
    expect(canTransitionPhase('planning', 'proposing')).toBe(true);
  });

  it('任意阶段可转 cancelled', () => {
    expect(canTransitionPhase('researching', 'cancelled')).toBe(true);
    expect(canTransitionPhase('executing', 'cancelled')).toBe(true);
  });

  it('终态不可再转移', () => {
    expect(canTransitionPhase('cancelled', 'executing')).toBe(false);
    expect(canTransitionPhase('cancelled', 'cancelled')).toBe(false);
  });

  it('重规划回流：executing/reviewing 可回 planning（escalation/评审 replan，预算控制次数）', () => {
    expect(canTransitionPhase('executing', 'planning')).toBe(true);
    expect(canTransitionPhase('reviewing', 'planning')).toBe(true);
  });

  it('其余回退仍禁止', () => {
    expect(canTransitionPhase('synthesizing', 'planning')).toBe(false);
    expect(canTransitionPhase('executing', 'researching')).toBe(false);
    expect(canTransitionPhase('delivering', 'reviewing')).toBe(false);
    expect(canTransitionPhase('proposing', 'preflight')).toBe(false);
  });

  it('同阶段幂等转移（初始阶段推送场景）', () => {
    expect(canTransitionPhase('researching', 'researching')).toBe(true);
    expect(canTransitionPhase('executing', 'executing')).toBe(true);
  });
});

describe('diffRevisionTasks', () => {
  it('按 expertId+task 文本匹配保留，其余记增删', () => {
    const current = [
      makeTask({ id: 't1', expertId: 'e1', description: '写页面' }),
      makeTask({ id: 't2', expertId: 'e2', description: '写接口' }),
    ];
    const revised = [
      { expertId: 'e1', task: '写页面' },
      { expertId: 'e3', task: '写测试' },
    ];
    const diff = diffRevisionTasks(current, revised);
    expect(diff.keptTaskIds).toEqual(['t1']);
    expect(diff.removedTaskIds).toEqual(['t2']);
    expect(diff.addedTasks.map((t) => t.expertId)).toEqual(['e3']);
  });

  it('全增全删边界', () => {
    const current = [makeTask({ id: 't1' })];
    const diff = diffRevisionTasks(current, []);
    expect(diff.removedTaskIds).toEqual(['t1']);
    expect(diff.addedTasks).toEqual([]);
    expect(diff.keptTaskIds).toEqual([]);
  });
});
