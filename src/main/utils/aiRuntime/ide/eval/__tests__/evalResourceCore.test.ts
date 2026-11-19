import {
  EvalResourceLimitError,
  createEvalResourceGuard,
} from '../evalResourceCore';
import type { EvalResourceViolation } from '../evalResourceCore';

// 断言存在资源违规并返回
function requireViolation(violation: EvalResourceViolation | null): EvalResourceViolation {
  if (!violation) {
    throw new Error('预期出现资源违规');
  }
  return violation;
}

describe('evalResourceCore', () => {
  it('默认不限制单元格与工具调用，并串行执行', () => {
    const guard = createEvalResourceGuard();

    const report = guard.report();
    expect(report.maxCells).toBeNull();
    expect(report.maxToolCalls).toBeNull();
    expect(report.maxPreludeBytes).toBeNull();
    expect(report.maxCodeBytes).toBeNull();
    expect(report.maxConcurrentCells).toBe(1);
    expect(report.cells).toBe(0);
    expect(report.toolCalls).toBe(0);
  });

  it('超过最大单元格数时返回结构化违规', () => {
    const guard = createEvalResourceGuard({ maxCells: 2 });

    expect(guard.beginCell('1 + 1')).toBeNull();
    guard.endCell();
    expect(guard.beginCell('2 + 2')).toBeNull();
    guard.endCell();

    const violation = requireViolation(guard.beginCell('3 + 3'));
    expect(violation.code).toBe('max-cells-exceeded');
    expect(violation.limit).toBe(2);
    expect(violation.actual).toBe(2);
    expect(guard.report().cells).toBe(2);
  });

  it('代码字节超出上限时拒绝执行且不做截断', () => {
    const guard = createEvalResourceGuard({ maxCodeBytes: 4 });

    const violation = requireViolation(guard.beginCell('12345'));

    expect(violation.code).toBe('code-too-large');
    expect(violation.limit).toBe(4);
    expect(violation.actual).toBe(5);
    expect(guard.report().lastCodeBytes).toBe(5);
    expect(guard.report().cells).toBe(0);
  });

  it('前置代码字节超出上限时返回结构化违规', () => {
    const guard = createEvalResourceGuard({ maxPreludeBytes: 3 });

    const violation = guard.checkPrelude('abcd');

    expect(violation?.code).toBe('prelude-too-large');
    expect(violation?.actual).toBe(4);
    expect(guard.report().preludeBytes).toBe(4);
  });

  it('工具调用总数超过上限时返回结构化违规', () => {
    const guard = createEvalResourceGuard({ maxToolCalls: 1 });

    expect(guard.recordToolCall()).toBeNull();
    const violation = requireViolation(guard.recordToolCall());

    expect(violation.code).toBe('max-tool-calls-exceeded');
    expect(guard.report().toolCalls).toBe(1);
  });

  it('并发单元格超过上限时拒绝并可通过结束释放名额', () => {
    const guard = createEvalResourceGuard({ maxConcurrentCells: 1 });

    expect(guard.beginCell('1')).toBeNull();
    const violation = requireViolation(guard.beginCell('2'));
    expect(violation.code).toBe('max-concurrent-cells-exceeded');

    guard.endCell();
    expect(guard.beginCell('3')).toBeNull();
    expect(guard.report().peakConcurrentCells).toBe(1);
    guard.endCell();
  });

  it('报告内存与时间预算', () => {
    const guard = createEvalResourceGuard({
      perCellTimeoutMs: 120,
      totalBudgetMs: 1000,
      memoryLimitBytes: 64 * 1024,
    });

    const report = guard.report();
    expect(report.perCellTimeoutMs).toBe(120);
    expect(report.totalBudgetMs).toBe(1000);
    expect(report.memoryLimitBytes).toBe(64 * 1024);
    expect(report.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(report.remainingBudgetMs).toBeGreaterThanOrEqual(0);
    expect(report.remainingBudgetMs).toBeLessThanOrEqual(1000);
  });

  it('资源违规可封装为带代码的错误', () => {
    const error = new EvalResourceLimitError({
      code: 'code-too-large',
      limit: 4,
      actual: 8,
      message: '代码超出上限',
    });

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('EvalResourceLimitError');
    expect(error.code).toBe('code-too-large');
    expect(error.limit).toBe(4);
    expect(error.actual).toBe(8);
    expect(error.message).toBe('代码超出上限');
  });
});
