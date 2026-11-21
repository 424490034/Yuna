/**
 * Research 状态机测试：状态流转、非法迁移拒绝、运行记录与停止/取消语义。
 */

import {
  applyResearchTransition,
  beginResearchRun,
  canTransitionResearch,
  createResearchState,
  finishResearchRun,
  getActiveResearchRun,
  isResearchTerminal,
} from '../researchStateCore';

describe('researchStateCore 状态迁移', () => {
  it('初始状态为空闲，仅允许启动', () => {
    const state = createResearchState(1_000);

    expect(state.status).toBe('idle');
    expect(state.iteration).toBe(0);
    expect(canTransitionResearch('idle', 'start')).toBe(true);
    expect(canTransitionResearch('idle', 'pause')).toBe(false);
    expect(canTransitionResearch('idle', 'reset')).toBe(false);
  });

  it('启动、暂停、恢复、完成形成合法链路', () => {
    const idle = createResearchState(1_000);
    const running = applyResearchTransition(idle, 'start', { nowMs: 1_100 });
    const paused = applyResearchTransition(running.state, 'pause', { nowMs: 1_200 });
    const resumed = applyResearchTransition(paused.state, 'resume', { nowMs: 1_300 });
    const completed = applyResearchTransition(resumed.state, 'complete', { nowMs: 1_400 });

    expect(running.ok).toBe(true);
    expect(running.state.status).toBe('running');
    expect(running.state.startedAt).toBe(1_100);
    expect(paused.state.status).toBe('paused');
    expect(resumed.state.status).toBe('running');
    expect(completed.state.status).toBe('completed');
    expect(completed.state.stopReason).toBe('completed');
    expect(isResearchTerminal(completed.state.status)).toBe(true);
  });

  it('非法迁移被拒绝且不改变原状态', () => {
    const running = applyResearchTransition(createResearchState(1_000), 'start', { nowMs: 1_000 }).state;
    const duplicateStart = applyResearchTransition(running, 'start', { nowMs: 1_100 });

    expect(duplicateStart.ok).toBe(false);
    expect(duplicateStart.error).toBe('invalid-transition');
    expect(duplicateStart.state).toBe(running);
  });

  it('终态只能重置回空闲', () => {
    const stopped = applyResearchTransition(createResearchState(1_000), 'start', { nowMs: 1_000 }).state;
    const cancelled = applyResearchTransition(stopped, 'cancel', { nowMs: 1_100 });
    const reset = applyResearchTransition(cancelled.state, 'reset', { nowMs: 1_200 });

    expect(canTransitionResearch('stopped', 'start')).toBe(false);
    expect(canTransitionResearch('stopped', 'reset')).toBe(true);
    expect(reset.ok).toBe(true);
    expect(reset.state.status).toBe('idle');
    expect(reset.state.runs).toEqual([]);
  });
});

describe('researchStateCore 运行记录与停止/取消语义', () => {
  it('仅运行态可开始运行记录并累加迭代', () => {
    const idle = createResearchState(1_000);
    const rejected = beginResearchRun(idle, { runId: 'run-1', command: 'git status', nowMs: 1_100 });
    const running = applyResearchTransition(idle, 'start', { nowMs: 1_100 }).state;
    const started = beginResearchRun(running, { runId: 'run-1', command: 'git status', nowMs: 1_200 });

    expect(rejected.ok).toBe(false);
    expect(rejected.error).toBe('invalid-transition');
    expect(started.ok).toBe(true);
    expect(started.state.iteration).toBe(1);
    expect(started.state.runs).toHaveLength(1);
    expect(getActiveResearchRun(started.state)?.runId).toBe('run-1');
  });

  it('重复运行标识被拒绝', () => {
    const running = applyResearchTransition(createResearchState(1_000), 'start', { nowMs: 1_000 }).state;
    const first = beginResearchRun(running, { runId: 'dup', command: 'git status', nowMs: 1_100 });
    const second = beginResearchRun(first.state, { runId: 'dup', command: 'git log', nowMs: 1_200 });

    expect(second.ok).toBe(false);
    expect(second.error).toBe('invalid-transition');
  });

  it('完成运行记录写入退出码与停止原因', () => {
    const running = applyResearchTransition(createResearchState(1_000), 'start', { nowMs: 1_000 }).state;
    const started = beginResearchRun(running, { runId: 'run-1', command: 'jest', nowMs: 1_100 });
    const finished = finishResearchRun(started.state, {
      runId: 'run-1',
      nowMs: 1_500,
      exitCode: 0,
      stopReason: 'completed',
    });

    expect(finished.ok).toBe(true);
    expect(finished.state.runs[0]?.finishedAt).toBe(1_500);
    expect(finished.state.runs[0]?.exitCode).toBe(0);
    expect(finished.state.runs[0]?.stopReason).toBe('completed');
    expect(getActiveResearchRun(finished.state)).toBeNull();
  });

  it('未知运行标识完成时返回未找到', () => {
    const running = applyResearchTransition(createResearchState(1_000), 'start', { nowMs: 1_000 }).state;
    const missing = finishResearchRun(running, { runId: 'missing', nowMs: 1_200 });

    expect(missing.ok).toBe(false);
    expect(missing.error).toBe('run-not-found');
  });

  it('停止与取消会终止进行中的运行记录并写入原因', () => {
    const running = applyResearchTransition(createResearchState(1_000), 'start', { nowMs: 1_000 }).state;
    const started = beginResearchRun(running, { runId: 'run-1', command: 'node task.js', nowMs: 1_100 });
    const stopped = applyResearchTransition(started.state, 'stop', { nowMs: 1_400, reason: 'duration-limit' });
    const cancelled = applyResearchTransition(started.state, 'cancel', { nowMs: 1_500 });

    expect(stopped.state.status).toBe('stopped');
    expect(stopped.state.stopReason).toBe('duration-limit');
    expect(stopped.state.runs[0]?.finishedAt).toBe(1_400);
    expect(stopped.state.runs[0]?.stopReason).toBe('duration-limit');
    expect(cancelled.state.status).toBe('stopped');
    expect(cancelled.state.stopReason).toBe('cancelled');
  });
});
