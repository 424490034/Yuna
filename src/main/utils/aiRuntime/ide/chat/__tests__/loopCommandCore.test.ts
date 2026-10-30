/**
 * loopCommandCore 单测 — /loop 循环体解析
 *
 * 覆盖：提示词、轮数前缀、紧凑/复合时长、空格分隔单位、stop/status 子命令、
 * 空参数、limit 形态非法的硬错误与硬钳制拒绝；while/until 条件循环解析
 * （裸关键词/引号命令/复合形态/缺命令硬错误/散文保持）。
 */

import {
  LOOP_MAX_DURATION_MS,
  LOOP_MAX_ROUNDS_HARD_CAP,
  parseLoopCommandArgs,
  parseLoopCommandText,
} from '../loopCommandCore';

describe('parseLoopCommandArgs（循环体解析）', () => {
  it('纯提示词 → 无上限循环体', () => {
    const parsed = parseLoopCommandArgs(['持续', '巡检', '日志']);
    expect(parsed).toEqual({ kind: 'start', prompt: '持续 巡检 日志', limit: undefined });
  });

  it('轮数前缀 + 提示词', () => {
    const parsed = parseLoopCommandArgs(['10', '修复', '失败的测试']);
    expect(parsed).toEqual({
      kind: 'start',
      prompt: '修复 失败的测试',
      limit: { kind: 'iterations', iterations: 10 },
    });
  });

  it('紧凑时长前缀（10m / 1h30m）', () => {
    expect(parseLoopCommandArgs(['10m', '盯紧'])).toEqual({
      kind: 'start',
      prompt: '盯紧',
      limit: { kind: 'duration', durationMs: 10 * 60_000 },
    });
    expect(parseLoopCommandArgs(['1h30m'])).toEqual({
      kind: 'start',
      prompt: undefined,
      limit: { kind: 'duration', durationMs: 90 * 60_000 },
    });
  });

  it('空格分隔的时长单位（10 minutes）', () => {
    expect(parseLoopCommandArgs(['10', 'minutes', '观察'])).toEqual({
      kind: 'start',
      prompt: '观察',
      limit: { kind: 'duration', durationMs: 10 * 60_000 },
    });
  });

  it('stop 子命令（含中文别名）', () => {
    expect(parseLoopCommandArgs(['stop'])).toEqual({ kind: 'stop' });
    expect(parseLoopCommandArgs(['停止'])).toEqual({ kind: 'stop' });
  });

  it('status 子命令（含中文别名）', () => {
    expect(parseLoopCommandArgs(['status'])).toEqual({ kind: 'status' });
    expect(parseLoopCommandArgs(['状态'])).toEqual({ kind: 'status' });
  });

  it('空参数 → 启动等待首个提示词', () => {
    expect(parseLoopCommandArgs([])).toEqual({ kind: 'start', prompt: undefined, limit: undefined });
  });

  it('limit 形态但非法 → 硬错误并附用法', () => {
    const negative = parseLoopCommandArgs(['-1', '任务']);
    expect(negative.kind).toBe('error');
    const fractional = parseLoopCommandArgs(['1.5h']);
    expect(fractional.kind).toBe('error');
    const unknownUnit = parseLoopCommandArgs(['10x']);
    expect(unknownUnit.kind).toBe('error');
    expect((unknownUnit as { message: string }).message).toContain('用法');
  });

  it('超过硬钳制上限 → 硬错误', () => {
    const tooManyRounds = parseLoopCommandArgs([String(LOOP_MAX_ROUNDS_HARD_CAP + 1)]);
    expect(tooManyRounds.kind).toBe('error');
    const tooLong = parseLoopCommandArgs(['25h']);
    expect(tooLong.kind).toBe('error');
    expect(LOOP_MAX_DURATION_MS).toBe(24 * 60 * 60 * 1000);
    expect(LOOP_MAX_ROUNDS_HARD_CAP).toBe(1000);
  });
});

describe('parseLoopCommandText（条件循环解析）', () => {
  it('while 条件 + 提示词', () => {
    expect(parseLoopCommandText('while check-cmd 修复测试')).toEqual({
      kind: 'start',
      prompt: '修复测试',
      limit: undefined,
      condition: { mode: 'while', command: 'check-cmd' },
    });
  });

  it('until 条件（引号命令含空格）', () => {
    expect(parseLoopCommandText('until "npm run lint" 盯紧')).toEqual({
      kind: 'start',
      prompt: '盯紧',
      limit: undefined,
      condition: { mode: 'until', command: 'npm run lint' },
    });
  });

  it('轮数前缀 + 条件（复合形态：轮数=条件模式熔断上限）', () => {
    expect(parseLoopCommandText('5 while check')).toEqual({
      kind: 'start',
      limit: { kind: 'iterations', iterations: 5 },
      condition: { mode: 'while', command: 'check' },
    });
  });

  it('条件无提示词 → 启动条件模式（待循环体）', () => {
    expect(parseLoopCommandText("while 'bun test'")).toEqual({
      kind: 'start',
      limit: undefined,
      condition: { mode: 'while', command: 'bun test' },
    });
  });

  it('条件缺命令 → 硬错误并附用法', () => {
    const bare = parseLoopCommandText('while');
    expect(bare.kind).toBe('error');
    expect((bare as { message: string }).message).toContain('用法');
    expect(parseLoopCommandText('10 until').kind).toBe('error');
  });

  it('条件命令引号未闭合 → 硬错误', () => {
    expect(parseLoopCommandText("while 'bun test").kind).toBe('error');
  });

  it('while 不在关键词位置时保持散文语义', () => {
    expect(parseLoopCommandText('run while checking')).toEqual({
      kind: 'start',
      prompt: 'run while checking',
      limit: undefined,
    });
  });

  it('词元数组口径与原文口径解析一致', () => {
    expect(parseLoopCommandArgs(['while', 'check-cmd', '修复'])).toEqual(
      parseLoopCommandText('while check-cmd 修复'),
    );
  });
});
