// info midRunTodoNudgeCore 单测：突变计数 / todo 清零 / 阈值与次数上限
import {
  MID_RUN_NUDGE_BACKOFF_DOUBLINGS,
  MID_RUN_NUDGE_MUTATION_THRESHOLD,
  MidRunTodoNudgeTracker,
  buildMidRunTodoNudge,
  isToolResultFailure,
  midRunNudgeThreshold,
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
    expect(tracker.takeNudge(2)).toContain('2 todo items still open');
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

  it('未响应提醒按退避翻倍触发（12/24/48/96/192 后稳定）', () => {
    const tracker = new MidRunTodoNudgeTracker();
    const runways = [
      MID_RUN_NUDGE_MUTATION_THRESHOLD,
      MID_RUN_NUDGE_MUTATION_THRESHOLD * 2,
      MID_RUN_NUDGE_MUTATION_THRESHOLD * 4,
      MID_RUN_NUDGE_MUTATION_THRESHOLD * 8,
      MID_RUN_NUDGE_MUTATION_THRESHOLD * 2 ** MID_RUN_NUDGE_BACKOFF_DOUBLINGS,
      MID_RUN_NUDGE_MUTATION_THRESHOLD * 2 ** MID_RUN_NUDGE_BACKOFF_DOUBLINGS,
    ];
    for (const runway of runways) {
      // info 差一次不触发，补齐后触发一次，立即再取不重复注入
      for (let i = 0; i < runway - 1; i++) {
        tracker.onToolResult('edit_file', false);
      }
      expect(tracker.takeNudge(2)).toBeNull();
      tracker.onToolResult('edit_file', false);
      expect(tracker.takeNudge(2)).toContain('2 todo items still open');
      expect(tracker.takeNudge(2)).toBeNull();
    }
  });

  it('成功写入 todo 重置退避，长轮次重新从 12 起步', () => {
    const tracker = new MidRunTodoNudgeTracker();
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD * 3; i++) {
      tracker.onToolResult('edit_file', false);
    }
    expect(tracker.takeNudge(1)).not.toBeNull();
    expect(tracker.takeNudge(1)).toBeNull();
    tracker.onToolResult('TodoWrite', false);
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
      tracker.onToolResult('edit_file', false);
    }
    expect(tracker.takeNudge(1)).not.toBeNull();
  });

  it('失败的 todo 写入不重置退避', () => {
    const tracker = new MidRunTodoNudgeTracker();
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
      tracker.onToolResult('edit_file', false);
    }
    expect(tracker.takeNudge(1)).not.toBeNull();
    tracker.onToolResult('TodoWrite', true);
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
      tracker.onToolResult('edit_file', false);
    }
    // info 退避仍在第二次：12 次写操作不足，补齐到 24 才触发
    expect(tracker.takeNudge(1)).toBeNull();
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
      tracker.onToolResult('edit_file', false);
    }
    expect(tracker.takeNudge(1)).not.toBeNull();
  });

  it('reset 清空计数与退避', () => {
    const tracker = new MidRunTodoNudgeTracker();
    for (let i = 0; i < MID_RUN_NUDGE_MUTATION_THRESHOLD; i++) {
      tracker.onToolResult('edit_file', false);
    }
    tracker.reset();
    expect(tracker.takeNudge(1)).toBeNull();
  });
});

describe('midRunNudgeThreshold', () => {
  it('指数退避并在上限封顶', () => {
    expect(midRunNudgeThreshold(0)).toBe(12);
    expect(midRunNudgeThreshold(1)).toBe(24);
    expect(midRunNudgeThreshold(2)).toBe(48);
    expect(midRunNudgeThreshold(3)).toBe(96);
    expect(midRunNudgeThreshold(4)).toBe(192);
    expect(midRunNudgeThreshold(99)).toBe(192);
  });
});

describe('buildMidRunTodoNudge', () => {
  it('单项不带复数后缀', () => {
    expect(buildMidRunTodoNudge(1)).toContain('1 todo item still open');
    expect(buildMidRunTodoNudge(1)).not.toContain('todo items still open');
    expect(buildMidRunTodoNudge(1)).toContain('`TodoWrite`');
  });

  it('多项带复数后缀', () => {
    expect(buildMidRunTodoNudge(3)).toContain('3 todo items still open');
    expect(buildMidRunTodoNudge(3)).toContain('<system-reminder>');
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
