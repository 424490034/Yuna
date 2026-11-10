// info explorationConvergenceCore 单测：只读连续计数、执行工具重置、提醒上限

import {
  buildExplorationConvergenceNotice,
  EXPLORATION_CONVERGENCE_EXECUTION_TOOLS,
  EXPLORATION_CONVERGENCE_MAX_PER_CYCLE,
  EXPLORATION_CONVERGENCE_READONLY_THRESHOLD,
  ExplorationConvergenceTracker,
  isExplorationExecutionTool,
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
  it('执行工具产生“清除/执行开始”信号并清空只读计数', () => {
    const tracker = new ExplorationConvergenceTracker();
    for (let i = 0; i < EXPLORATION_CONVERGENCE_READONLY_THRESHOLD; i += 1) {
      tracker.onToolResult('grep', false);
    }
    // info 提醒已产生（模拟 step 边界消费并进入已消费列表）
    expect(tracker.takeNotice()).toContain('探索收敛提醒');
    // info 出现执行类工具结果：应返回执行开始信号，供调用方清除已消费提醒
    expect(tracker.onToolResult('write', false)).toBe('execution-started');
    // info 后续只读重新累计前不会再提醒
    expect(tracker.takeNotice()).toBeNull();
  });

  it('只读工具结果不产生执行信号', () => {
    const tracker = new ExplorationConvergenceTracker();
    expect(tracker.onToolResult('grep', false)).toBeNull();
    expect(tracker.onToolResult('read', true)).toBeNull();
  });

  it('执行工具表覆盖判定函数', () => {
    for (const toolName of EXPLORATION_CONVERGENCE_EXECUTION_TOOLS) {
      expect(isExplorationExecutionTool(toolName)).toBe(true);
    }
    expect(isExplorationExecutionTool('grep')).toBe(false);
    expect(isExplorationExecutionTool('')).toBe(false);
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
