/**
 * balanceCore 单测 — 修复负载划分
 * 覆盖：同文件诊断不跨批；批次双上限生效；空诊断返回空；并发度计算；语言推断
 */
import {
  calcConcurrency,
  collectLanguages,
  diagnosticWeight,
  estimateDiagnosticBytes,
  groupDiagnosticsByFile,
  inferLanguageFromPath,
  planBatches,
} from '../balanceCore';
import type { CleanseDiagnostic } from '../types';

/** 构造诊断（缺省字段兜底） */
function makeDiagnostic(partial: Partial<CleanseDiagnostic> & { rule: string; message: string }): CleanseDiagnostic {
  return { checker: 'tsc', severity: 'warning', ...partial };
}

describe('planBatches 装箱', () => {
  it('空诊断返回空数组', () => {
    expect(planBatches([])).toEqual([]);
  });

  it('同文件诊断不跨批（组超限时整组独占一批）', () => {
    const diagnostics = Array.from({ length: 12 }, (_, i) =>
      makeDiagnostic({ file: 'a.ts', line: i + 1, rule: `r${i}`, message: 'm' }),
    );
    const batches = planBatches(diagnostics, { maxDiagnosticsPerBatch: 5, maxBytesPerBatch: 100000, maxConcurrency: 2 });
    expect(batches).toHaveLength(1);
    expect(batches[0].diagnostics).toHaveLength(12);
    expect(batches[0].groups[0].file).toBe('a.ts');
  });

  it('批次诊断数上限生效且同文件仍不跨批', () => {
    const diagnostics = [
      ...Array.from({ length: 6 }, (_, i) => makeDiagnostic({ file: 'a.ts', line: i + 1, rule: `r${i}`, message: 'm' })),
      ...Array.from({ length: 6 }, (_, i) => makeDiagnostic({ file: 'b.ts', line: i + 1, rule: `r${i}`, message: 'm' })),
    ];
    const batches = planBatches(diagnostics, { maxDiagnosticsPerBatch: 8, maxBytesPerBatch: 100000, maxConcurrency: 2 });
    expect(batches).toHaveLength(2);
    for (const batch of batches) {
      expect(batch.diagnostics.length).toBeLessThanOrEqual(8);
    }
    expect(batches[0].groups.map((g) => g.file)).toEqual(['a.ts']);
    expect(batches[1].groups.map((g) => g.file)).toEqual(['b.ts']);
  });

  it('批次字节量上限生效', () => {
    const longMessage = 'x'.repeat(100);
    const diagnostics = [
      makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: longMessage }),
      makeDiagnostic({ file: 'b.ts', line: 1, rule: 'r2', message: longMessage }),
    ];
    // 单条约 114 字节，上限 150 时两文件必须分批
    const batches = planBatches(diagnostics, { maxDiagnosticsPerBatch: 10, maxBytesPerBatch: 150, maxConcurrency: 2 });
    expect(batches).toHaveLength(2);
    for (const batch of batches) {
      const bytes = batch.diagnostics.reduce((sum, d) => sum + estimateDiagnosticBytes(d), 0);
      expect(bytes).toBeLessThanOrEqual(150);
    }
  });

  it('项目级诊断（无文件）聚为一组', () => {
    const diagnostics = [
      makeDiagnostic({ rule: 'r1', message: 'm1' }),
      makeDiagnostic({ rule: 'r2', message: 'm2' }),
    ];
    const groups = groupDiagnosticsByFile(diagnostics);
    expect(groups).toHaveLength(1);
    expect(groups[0].file).toBeUndefined();
    expect(groups[0].diagnostics).toHaveLength(2);
  });
});

describe('权重与并发度', () => {
  it('缺行号的 error 权重高于带行号的 warning', () => {
    const errorNoLine = makeDiagnostic({ severity: 'error', rule: 'r', message: 'm' });
    const warningWithLine = makeDiagnostic({ severity: 'warning', line: 3, rule: 'r', message: 'm' });
    expect(diagnosticWeight(errorNoLine)).toBeGreaterThan(diagnosticWeight(warningWithLine));
  });

  it('并发度取批次数与上限的较小值且至少为 1', () => {
    expect(calcConcurrency(7, 4)).toBe(4);
    expect(calcConcurrency(2, 4)).toBe(2);
    expect(calcConcurrency(0, 4)).toBe(1);
  });
});

describe('语言推断', () => {
  it('按扩展名映射语言（大小写不敏感）', () => {
    expect(inferLanguageFromPath('src/a.ts')).toBe('typescript');
    expect(inferLanguageFromPath('lib/x.PY')).toBe('python');
    expect(inferLanguageFromPath('README')).toBe('');
    expect(inferLanguageFromPath(undefined)).toBe('');
  });

  it('收集语言：显式 language 优先且去重保序', () => {
    const languages = collectLanguages([
      makeDiagnostic({ rule: 'r', message: 'm', language: 'rust' }),
      makeDiagnostic({ rule: 'r', message: 'm', file: 'a.ts' }),
      makeDiagnostic({ rule: 'r', message: 'm', file: 'b.rs' }),
    ]);
    expect(languages).toEqual(['rust', 'typescript']);
  });
});
