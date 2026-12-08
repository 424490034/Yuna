// info toolEffectCore 单测：effect 归类、路径提取与冲突等待判定
import {
  effectWaitsFor,
  extractEffectPaths,
  resolveIdeToolEffect,
  type IdeToolEffect,
} from '../toolEffectCore';

describe('extractEffectPaths', () => {
  it('从单字段与数组提取并归一化路径', () => {
    expect(extractEffectPaths({ path: 'src\\a.ts' })).toEqual(['src/a.ts']);
    expect(extractEffectPaths({ file_path: './src/b.ts' })).toEqual(['src/b.ts']);
    expect(extractEffectPaths({ paths: ['x/1.ts', 'x\\2.ts', 'x/1.ts'] })).toEqual([
      'x/1.ts',
      'x/2.ts',
    ]);
  });

  it('非对象或无路径字段返回空数组', () => {
    expect(extractEffectPaths(undefined)).toEqual([]);
    expect(extractEffectPaths('a.ts')).toEqual([]);
    expect(extractEffectPaths({ offset: 1 })).toEqual([]);
  });
});

describe('resolveIdeToolEffect', () => {
  it('只读工具归类为 read 并携带路径', () => {
    expect(resolveIdeToolEffect('read', { path: 'a.ts' })).toEqual({
      kind: 'read',
      paths: ['a.ts'],
    });
    expect(resolveIdeToolEffect('glob', {})).toEqual({ kind: 'read', paths: [] });
  });

  it('写类工具归类为 write 并携带路径', () => {
    expect(resolveIdeToolEffect('edit_file', { file_path: 'a.ts' })).toEqual({
      kind: 'write',
      paths: ['a.ts'],
    });
  });

  it('命令/求值/无副作用/未知工具各自归类', () => {
    expect(resolveIdeToolEffect('run_command', {}).kind).toBe('command');
    expect(resolveIdeToolEffect('eval', {}).kind).toBe('eval');
    expect(resolveIdeToolEffect('begin_outcome', {}).kind).toBe('none');
    expect(resolveIdeToolEffect('some_future_tool', {}).kind).toBe('barrier');
  });
});

describe('effectWaitsFor', () => {
  const read = (paths: string[]): IdeToolEffect => ({ kind: 'read', paths });
  const write = (paths: string[]): IdeToolEffect => ({ kind: 'write', paths });
  const command: IdeToolEffect = { kind: 'command', paths: [] };
  const evalEffect: IdeToolEffect = { kind: 'eval', paths: [] };
  const barrier: IdeToolEffect = { kind: 'barrier', paths: [] };
  const none: IdeToolEffect = { kind: 'none', paths: [] };

  it('读读从不冲突', () => {
    expect(effectWaitsFor(read(['a.ts']), read(['a.ts']))).toBe(false);
    expect(effectWaitsFor(read([]), read(['a.ts']))).toBe(false);
  });

  it('写写仅同文件冲突；未知写目标保守串行', () => {
    expect(effectWaitsFor(write(['a.ts']), write(['a.ts']))).toBe(true);
    expect(effectWaitsFor(write(['a.ts']), write(['b.ts']))).toBe(false);
    expect(effectWaitsFor(write([]), write(['b.ts']))).toBe(true);
  });

  it('读写仅同文件冲突；未知读目标容错并行', () => {
    expect(effectWaitsFor(write(['a.ts']), read(['a.ts']))).toBe(true);
    expect(effectWaitsFor(write(['a.ts']), read(['b.ts']))).toBe(false);
    expect(effectWaitsFor(write([]), read(['b.ts']))).toBe(true);
    expect(effectWaitsFor(write(['a.ts']), read([]))).toBe(false);
  });

  it('命令/求值/屏障与任何调用冲突', () => {
    expect(effectWaitsFor(command, read(['a.ts']))).toBe(true);
    expect(effectWaitsFor(read(['a.ts']), command)).toBe(true);
    expect(effectWaitsFor(evalEffect, write(['a.ts']))).toBe(true);
    expect(effectWaitsFor(barrier, none)).toBe(true);
    expect(effectWaitsFor(none, barrier)).toBe(true);
  });

  it('无副作用工具不与读/写冲突', () => {
    expect(effectWaitsFor(none, read(['a.ts']))).toBe(false);
    expect(effectWaitsFor(write(['a.ts']), none)).toBe(false);
  });
});
