/**
 * reportCore 单测 — 进度/汇总报告纯函数
 * 覆盖：报告字段完整；残留与已修账目一致；轮次统计；批次进度快照
 */
import { emptyProgressSnapshot, reduceProgressSnapshot, summarizeReport } from '../reportCore';
import type { CleanseLoopRoundsInput } from '../reportCore';
import type { CleanseDiagnostic, CleanseProgressEvent, CleanseRoundResult } from '../types';

/** 构造诊断（缺省字段兜底） */
function makeDiagnostic(partial: Partial<CleanseDiagnostic> & { rule: string; message: string }): CleanseDiagnostic {
  return { checker: 'tsc', severity: 'warning', ...partial };
}

/** 构造单轮结果 */
function makeRound(partial: Partial<CleanseRoundResult> & { round: number }): CleanseRoundResult {
  return {
    dispatched: [],
    remaining: [],
    repaired: [],
    dispatch: { outcomes: [], failedBatches: [], aborted: false },
    ...partial,
  };
}

describe('summarizeReport', () => {
  it('空输入产出字段完整的零值报告', () => {
    const report = summarizeReport({ initialDiagnostics: [], rounds: [] });
    expect(report).toMatchObject({
      rounds: 0,
      status: 'clean',
      totalInitial: 0,
      totalRemaining: 0,
      totalRepaired: 0,
      repairedByRule: {},
      remainingByFile: {},
      remainingDiagnostics: [],
      failedBatches: [],
    });
  });

  it('报告字段完整：轮次/已修/残留/失败批次', () => {
    const input: CleanseLoopRoundsInput = {
      initialDiagnostics: [
        makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm1' }),
        makeDiagnostic({ file: 'b.py', line: 2, rule: 'r2', message: 'm2' }),
      ],
      rounds: [
        makeRound({ round: 1, remaining: [makeDiagnostic({ file: 'b.py', line: 2, rule: 'r2', message: 'm2' })], repaired: [makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm1' })] }),
        makeRound({ round: 2 }),
      ],
    };
    const report = summarizeReport(input);
    expect(report.rounds).toBe(2);
    expect(report.status).toBe('clean');
    expect(report.totalInitial).toBe(2);
    expect(report.totalRepaired).toBe(1);
    expect(report.totalRemaining).toBe(0);
    expect(report.repairedByRule).toEqual({ r1: 1 });
    expect(report.failedBatches).toEqual([]);
    expect(report.remainingDiagnostics).toEqual([]);
  });

  it('残留与已修账目一致（初始 = 已修 + 残留）', () => {
    const r1 = makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm1' });
    const r2 = makeDiagnostic({ file: 'a.ts', line: 2, rule: 'r2', message: 'm2' });
    const r3 = makeDiagnostic({ file: 'b.py', line: 3, rule: 'r3', message: 'm3' });
    const input: CleanseLoopRoundsInput = {
      initialDiagnostics: [r1, r2, r3],
      rounds: [makeRound({ round: 1, remaining: [r3], repaired: [r1] }), makeRound({ round: 2, remaining: [r3], repaired: [r2] })],
    };
    const report = summarizeReport(input);
    expect(report.totalInitial).toBe(report.totalRepaired + report.totalRemaining);
    expect(report.totalRepaired).toBe(2);
    expect(report.totalRemaining).toBe(1);
    expect(report.remainingDiagnostics.map((d) => d.rule)).toEqual(['r3']);
    expect(report.remainingByFile).toEqual({ 'b.py': 1 });
    expect(report.status).toBe('unresolved');
  });

  it('失败批次与新引入诊断计入账目', () => {
    const input: CleanseLoopRoundsInput = {
      initialDiagnostics: [makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm1' })],
      rounds: [
        makeRound({
          round: 1,
          remaining: [makeDiagnostic({ file: 'a.ts', line: 9, rule: 'r-new', message: '新引入' })],
          repaired: [makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm1' })],
          dispatch: { outcomes: [], failedBatches: [2], aborted: false },
        }),
      ],
    };
    const report = summarizeReport(input);
    expect(report.failedBatches).toEqual([2]);
    expect(report.totalRemaining).toBe(1);
    expect(report.status).toBe('unresolved');
  });

  it('中止运行优先标记 aborted（不误报全部通过）', () => {
    const report = summarizeReport({ initialDiagnostics: [], rounds: [], aborted: true });
    expect(report.status).toBe('aborted');
  });

  it('不可定位诊断进入未修复清单并计入跳过统计', () => {
    const locatable = makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm1' });
    const unlocatable = makeDiagnostic({ rule: 'no-line', message: '项目级无行号' });
    const report = summarizeReport({
      initialDiagnostics: [locatable, unlocatable],
      rounds: [makeRound({ round: 1, remaining: [], repaired: [locatable] })],
      unlocatableDiagnostics: [unlocatable],
    });
    expect(report.status).toBe('unresolved');
    expect(report.totalInitial).toBe(2);
    expect(report.totalRepaired).toBe(1);
    expect(report.totalRemaining).toBe(1);
    expect(report.unlocatableDiagnostics.map((item) => item.rule)).toEqual(['no-line']);
    expect(report.totalSkipped).toBe(1);
    expect(report.remainingDiagnostics.map((item) => item.rule)).toEqual(['no-line']);
  });

  it('修复批次失败保留批次诊断与输出上下文', () => {
    const diagnostic = makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm1' });
    const batch = {
      index: 2,
      groups: [{ file: 'a.ts', diagnostics: [diagnostic], weight: 1 }],
      diagnostics: [diagnostic],
      diagnosticCount: 1,
      bytes: 10,
      weight: 1,
    };
    const report = summarizeReport({
      initialDiagnostics: [diagnostic],
      rounds: [
        makeRound({
          round: 1,
          dispatched: [batch],
          remaining: [diagnostic],
          dispatch: {
            outcomes: [{ batchIndex: 2, success: false, output: '子代理输出片段', error: '子代理失败' }],
            failedBatches: [2],
            aborted: false,
          },
        }),
      ],
    });
    expect(report.failureContexts).toHaveLength(1);
    expect(report.failureContexts[0]).toMatchObject({
      stage: 'repair',
      batchIndex: 2,
      error: '子代理失败',
      output: '子代理输出片段',
    });
    expect(report.failureContexts[0].diagnostics.map((item) => item.rule)).toEqual(['r1']);
    expect(report.status).toBe('unresolved');
  });

  it('验证失败保留检查器与诊断上下文', () => {
    const diagnostic = makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm1' });
    const report = summarizeReport({
      initialDiagnostics: [diagnostic],
      rounds: [
        makeRound({
          round: 1,
          remaining: [diagnostic],
          verificationFailures: [
            { checker: 'tsc', language: 'typescript', error: '验证进程崩溃', diagnostics: [diagnostic] },
          ],
        }),
      ],
    });
    expect(report.failureContexts).toHaveLength(1);
    expect(report.failureContexts[0]).toMatchObject({
      stage: 'verify',
      checker: 'tsc',
      error: '验证进程崩溃',
    });
    expect(report.failureContexts[0].diagnostics).toHaveLength(1);
  });

  it('批次进度快照按事件还原当前批/轮次', () => {
    const events: CleanseProgressEvent[] = [
      { type: 'round-start', round: 1, totalDiagnostics: 4 },
      { type: 'batch-start', round: 1, batchIndex: 0, totalBatches: 2, activeBefore: 0, activeAfter: 1 },
    ];
    const snapshot = events.reduce(reduceProgressSnapshot, emptyProgressSnapshot());
    expect(snapshot).toEqual({
      currentRound: 1,
      totalRounds: 0,
      currentBatch: 1,
      totalBatches: 2,
      activeBatches: 1,
      finishedBatches: 0,
    });
  });
});
