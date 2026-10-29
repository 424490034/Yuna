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
