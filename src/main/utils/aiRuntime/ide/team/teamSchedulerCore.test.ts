/**
 * teamSchedulerCore 单测 — 五种调度策略排序行为
 *
 * 纯逻辑无 Electron/Node 依赖，覆盖：
 * - fifo 保序 / 单任务早退
 * - round-robin 按专家轮转 + 游标持久
 * - least-busy 按负载升序
 * - dependency-first BFS 统计全部间接下游（关键路径优先）
 * - capability-match 专家画像关键词亲和度双向打分（缺省回退历史完成数）
 */
import { rankReadyTasks, type SchedulableTask } from './teamSchedulerCore';

/** 构造测试任务（缺省字段兜底） */
function makeTask(partial: Partial<SchedulableTask> & { id: string }): SchedulableTask {
  return {
    expertId: `expert-${partial.id}`,
    ...partial,
  };
}

describe('fifo 与早退', () => {
  it('单任务直接返回且游标不变', () => {
    const ready = [makeTask({ id: 't1' })];
    expect(rankReadyTasks(ready, 'dependency-first', {}, {}, 7)).toEqual({
      ranked: [ready[0]],
      nextCursor: 7,
    });
  });

  it('未知策略回退 fifo 保序', () => {
    const ready = [makeTask({ id: 'b' }), makeTask({ id: 'a' })];
    const { ranked } = rankReadyTasks(ready, 'unknown-strategy' as never, {});
    expect(ranked.map((t) => t.id)).toEqual(['b', 'a']);
  });

  it('fifo 保持就绪计算顺序', () => {
    const ready = [makeTask({ id: 't2' }), makeTask({ id: 't1' })];
    const { ranked } = rankReadyTasks(ready, 'fifo', {});
    expect(ranked.map((t) => t.id)).toEqual(['t2', 't1']);
  });
});

describe('round-robin', () => {
  it('按专家轮询交错派发并返回新游标', () => {
    const ready = [
      makeTask({ id: 'a', expertId: 'e1' }),
      makeTask({ id: 'b', expertId: 'e1' }),
      makeTask({ id: 'c', expertId: 'e2' }),
    ];
    const { ranked, nextCursor } = rankReadyTasks(ready, 'round-robin', {}, {}, 0);
    expect(ranked.map((t) => t.id)).toEqual(['a', 'c', 'b']);
    expect(nextCursor).toBe(3);
  });
});

describe('least-busy', () => {
  it('负载低的专家任务优先', () => {
    const ready = [
      makeTask({ id: 'a', expertId: 'e1' }),
      makeTask({ id: 'b', expertId: 'e2' }),
    ];
    const { ranked } = rankReadyTasks(ready, 'least-busy', { e1: 2, e2: 0 });
    expect(ranked.map((t) => t.id)).toEqual(['b', 'a']);
  });
});

describe('dependency-first', () => {
  it('BFS 统计全部间接下游：阻塞链越长的任务越优先', () => {
    // info t1 → u1 → u2 链式下游共 2 个；t2 无下游
    const allTasks = [
      makeTask({ id: 't2' }),
      makeTask({ id: 't1' }),
      makeTask({ id: 'u1', dependencies: ['t1'] }),
      makeTask({ id: 'u2', dependencies: ['u1'] }),
    ];
    const ready = [allTasks[1]!, allTasks[0]!];
    const { ranked } = rankReadyTasks(ready, 'dependency-first', {}, {}, 0, { allTasks });
    expect(ranked.map((t) => t.id)).toEqual(['t1', 't2']);
  });

  it('未传全量任务图时退化为就绪集内推断（不抛错）', () => {
    const ready = [makeTask({ id: 'a' }), makeTask({ id: 'b' })];
    const { ranked } = rankReadyTasks(ready, 'dependency-first', {});
    expect(ranked.map((t) => t.id)).toEqual(['a', 'b']);
  });
});

describe('capability-match', () => {
  // info 两个专家画像：前端偏 react/styling，后端偏 database/migration
  const specialists = [
    { id: 'fe', name: 'Frontend Expert', systemPrompt: 'react styling components', assignmentKey: 'frontend' },
    { id: 'be', name: 'Backend Expert', systemPrompt: 'database api migration', assignmentKey: 'backend' },
  ];

  it('关键词亲和度双向打分：对口任务优先', () => {
    const ready = [
      makeTask({ id: 'be-task', expertId: 'be', description: 'database migration plan' }),
      makeTask({ id: 'fe-task', expertId: 'fe', description: 'react component styling work' }),
    ];
    const { ranked } = rankReadyTasks(ready, 'capability-match', {}, {}, 0, { specialists });
    expect(ranked.map((t) => t.id)).toEqual(['fe-task', 'be-task']);
  });

  it('专家画像缺失时回退历史完成数排序', () => {
    const ready = [
      makeTask({ id: 'a', expertId: 'e1' }),
      makeTask({ id: 'b', expertId: 'e2' }),
    ];
    const { ranked } = rankReadyTasks(ready, 'capability-match', {}, { e1: 5, e2: 1 });
    expect(ranked.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('承接专家不在画像内时亲和度记 0（排后）', () => {
    const ready = [
      makeTask({ id: 'ghost-task', expertId: 'ghost', description: 'react component styling work' }),
      makeTask({ id: 'fe-task', expertId: 'fe', description: 'react component styling work' }),
    ];
    const { ranked } = rankReadyTasks(ready, 'capability-match', {}, {}, 0, { specialists });
    expect(ranked.map((t) => t.id)).toEqual(['fe-task', 'ghost-task']);
  });
});
