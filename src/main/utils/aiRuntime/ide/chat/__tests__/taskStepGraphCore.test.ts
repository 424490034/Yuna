import { propagateTaskStepFailure } from '../taskStepGraphCore';
import type { TaskStepState } from '../taskStepsTypes';

// info 构造步骤测试夹具
function step(id: string, dependsOn: string[], status: TaskStepState['status'] = 'pending'): TaskStepState {
  return {
    id,
    prompt: id,
    status,
    dependsOn,
  };
}

describe('taskStepGraphCore', () => {
  it('失败沿依赖链按队列顺序传播并跳过全部后继', () => {
    const graph: TaskStepState[] = [
      step('a', [], 'failed'),
      step('b', ['a']),
      step('c', ['b']),
      step('d', ['c']),
    ];
    expect(propagateTaskStepFailure(graph, 'a')).toEqual(['b', 'c', 'd']);
    expect(graph.slice(1).every((item) => item.status === 'skipped')).toBe(true);
  });

  it('不修改无关分支', () => {
    const graph: TaskStepState[] = [
      step('a', [], 'failed'),
      step('b', ['a']),
      step('c', [], 'pending'),
    ];
    propagateTaskStepFailure(graph, 'a');
    expect(graph[2]?.status).toBe('pending');
  });
});
