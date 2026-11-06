// info explorationConvergenceCore 单测：只读连续计数、执行工具重置、提醒上限

import {
  buildExplorationConvergenceNotice,
  EXPLORATION_CONVERGENCE_MAX_PER_CYCLE,
  EXPLORATION_CONVERGENCE_READONLY_THRESHOLD,
  ExplorationConvergenceTracker,
} from '../explorationConvergenceCore';

describe('ExplorationConvergenceTracker', () => {
  it('未达阈值不提醒', () => {
    const tracker = new ExplorationConvergenceTracker();
    for (let i = 0; i < EXPLORATION_CONVERGENCE_READONLY_THRESHOLD - 1; i += 1) {
      tracker.onToolResult('grep', false);
    }
    expect(tracker.takeNotice()).toBeNull();
  });

  it('连续只读达到阈值后提醒并重置计数', () => {
    const tracker = new ExplorationConvergenceTracker();
    for (let i = 0; i < EXPLORATION_CONVERGENCE_READONLY_THRESHOLD; i += 1) {
      tracker.onToolResult('read', false);
    }
    expect(tracker.takeNotice()).toContain('探索收敛提醒');
    expect(tracker.takeNotice()).toBeNull();
  });

  it('写类工具重置只读计数', () => {
    const tracker = new ExplorationConvergenceTracker();
    for (let i = 0; i < EXPLORATION_CONVERGENCE_READONLY_THRESHOLD; i += 1) {
      tracker.onToolResult('grep', false);
    }
    tracker.onToolResult('edit', false);
    expect(tracker.takeNotice()).toBeNull();
  });

  it('失败的工具结果不计入只读连续数', () => {
    const tracker = new ExplorationConvergenceTracker();
    for (let i = 0; i < EXPLORATION_CONVERGENCE_READONLY_THRESHOLD; i += 1) {
      tracker.onToolResult('grep', true);
    }
    expect(tracker.takeNotice()).toBeNull();
  });

  it('每轮提醒次数有上限', () => {
    const tracker = new ExplorationConvergenceTracker();
    for (let round = 0; round < EXPLORATION_CONVERGENCE_MAX_PER_CYCLE + 1; round += 1) {
      for (let i = 0; i < EXPLORATION_CONVERGENCE_READONLY_THRESHOLD; i += 1) {
        tracker.onToolResult('find', false);
      }
      tracker.takeNotice();
    }
    // 第 3 轮达到上限后不再提醒
    for (let i = 0; i < EXPLORATION_CONVERGENCE_READONLY_THRESHOLD; i += 1) {
      tracker.onToolResult('find', false);
    }
    expect(tracker.takeNotice()).toBeNull();
  });
});

describe('buildExplorationConvergenceNotice', () => {
  it('包含连续次数与收敛动作', () => {
    const text = buildExplorationConvergenceNotice(12);
    expect(text).toContain('12 次只读工具调用');
    expect(text).toContain('直接编辑');
    expect(text).toContain('派发子任务');
  });
});
