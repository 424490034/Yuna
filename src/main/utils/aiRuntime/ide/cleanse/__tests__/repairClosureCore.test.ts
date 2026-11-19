/**
 * repairClosureCore 单测 — CL4 修复闭环定位约束
 * 覆盖：可定位判定（文件 + 正整数行号）、可修复/不可定位拆分、去重保序。
 */
import { isDiagnosticLocatable, partitionLocatableDiagnostics } from '../repairClosureCore';
import type { CleanseDiagnostic } from '../types';

/** 构造诊断（缺省字段兜底） */
function makeDiagnostic(partial: Partial<CleanseDiagnostic> & { rule: string; message: string }): CleanseDiagnostic {
  return { checker: 'tsc', severity: 'warning', ...partial };
}

describe('isDiagnosticLocatable', () => {
  it('文件与正整数行号齐备才算可定位', () => {
    expect(isDiagnosticLocatable(makeDiagnostic({ file: 'a.ts', line: 3, rule: 'r', message: 'm' }))).toBe(true);
    expect(isDiagnosticLocatable(makeDiagnostic({ file: 'a.ts', rule: 'r', message: 'm' }))).toBe(false);
    expect(isDiagnosticLocatable(makeDiagnostic({ file: 'a.ts', line: 0, rule: 'r', message: 'm' }))).toBe(false);
    expect(isDiagnosticLocatable(makeDiagnostic({ line: 3, rule: 'r', message: 'm' }))).toBe(false);
    expect(isDiagnosticLocatable(makeDiagnostic({ file: '  ', line: 3, rule: 'r', message: 'm' }))).toBe(false);
  });
});

describe('partitionLocatableDiagnostics', () => {
  it('拆分可修复与不可定位诊断并去重保序', () => {
    const first = makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm1' });
    const second = makeDiagnostic({ file: 'b.py', line: 2, rule: 'r2', message: 'm2' });
    const project = makeDiagnostic({ rule: 'no-line', message: '项目级无行号' });
    const result = partitionLocatableDiagnostics([first, project, second, first, project]);
    expect(result.locatable.map((item) => item.rule)).toEqual(['r1', 'r2']);
    expect(result.unlocatable.map((item) => item.rule)).toEqual(['no-line']);
  });
});
