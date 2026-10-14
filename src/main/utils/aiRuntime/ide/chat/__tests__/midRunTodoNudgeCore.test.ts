// info midRunTodoNudgeCore 单测：突变计数 / todo 清零 / 阈值与次数上限
import {
  MID_RUN_NUDGE_MAX_PER_CYCLE,
  MID_RUN_NUDGE_MUTATION_THRESHOLD,
  MidRunTodoNudgeTracker,
  buildMidRunTodoNudge,
  isToolResultFailure,
} from '../midRunTodoNudgeCore';

describe('MidRunTodoNudgeTracker', () => {
  it('未达阈值不触发', () => {
    const tracker = new MidRunTodoNudgeTracker();
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD - 1; i++) {
      tracker.onToolResult('edit_file', false);
    }
    expect(tracker.takeNudge(1)).toBeNull();
  });

  it('达阈值且存在未完成待办 → 触发', () => {
    const tracker = new MidRunTodoNudgeTracker();
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
      tracker.onToolResult('edit_file', false);
    }
    expect(tracker.takeNudge(2)).toContain('2 个未完成待办项');
  });

  it('无未完成待办不触发', () => {
    const tracker = new MidRunTodoNudgeTracker();
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
      tracker.onToolResult('run_command', false);
    }
    expect(tracker.takeNudge(0)).toBeNull();
  });

  it('TodoWrite 写入清零突变计数', () => {
    const tracker = new MidRunTodoNudgeTracker();
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
      tracker.onToolResult('write_file', false);
    }
    tracker.onToolResult('TodoWrite', false);
    expect(tracker.takeNudge(1)).toBeNull();
  });

  it('失败结果不计入突变', () => {
    const tracker = new MidRunTodoNudgeTracker();
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
      tracker.onToolResult('edit_file', true);
    }
    expect(tracker.takeNudge(1)).toBeNull();
  });

  it('每周期提醒次数上限', () => {
    const tracker = new MidRunTodoNudgeTracker();
    let fired = 0;
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
        tracker.onToolResult('edit_file', false);
      }
      if (tracker.takeNudge(1)) {
        fired += 1;
      }
    }
    expect(fired).toBe(MID_RUN_NUDGE_MAX_PER_CYCLE);
  });

  it('reset 清空计数', () => {
    const tracker = new MidRunTodoNudgeTracker();
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
      tracker.onToolResult('edit_file', false);
    }
    tracker.reset();
    expect(tracker.takeNudge(1)).toBeNull();
  });
});

describe('buildMidRunTodoNudge', () => {  it('单项不带复数说明', () => {
    expect(buildMidRunTodoNudge(1)).toContain('1 个未完成待办项');
    expect(buildMidRunTodoNudge(1)).not.toContain('进行项标记');
  });

  it('多项带复数说明', () => {
    expect(buildMidRunTodoNudge(3)).toContain('进行项标记 in_progress');
  });
});

describe('isToolResultFailure', () => {
  it('error-text / error-json 视为失败', () => {
    expect(isToolResultFailure({ type: 'error-text', value: 'boom' })).toBe(true);
    expect(isToolResultFailure({ type: 'error-json' })).toBe(true);
  });

  it('旧版 isError 字段视为失败', () => {
    expect(isToolResultFailure({ isError: true })).toBe(true);
  });

  it('正常文本输出与空值不算失败', () => {
    expect(isToolResultFailure({ type: 'text', value: 'ok' })).toBe(false);
    expect(isToolResultFailure(undefined)).toBe(false);
    expect(isToolResultFailure('plain')).toBe(false);
  });
});
