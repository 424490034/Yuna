/**
 * loopCore 单测 — 验证闭环
 * 覆盖：二轮未过即停；全过收敛；零诊断直接收敛；验证按语言分流；修后残留账目；轮次进度上报
 */
import { resolveVerifyCheckers, runRepairLoop } from '../loopCore';
import type {
  CleanseDiagnostic,
  CleanseProgressEvent,
  CleanseVerifyChecker,
  CleanseVerifyRunner,
} from '../types';

/** 构造诊断（缺省字段兜底） */
function makeDiagnostic(partial: Partial<CleanseDiagnostic> & { rule: string; message: string }): CleanseDiagnostic {
  return { checker: 'tsc', severity: 'warning', ...partial };
}

/** 构造通过型执行器 fake（所有批次成功） */
function makePassExecutor(): { run: (batch: { index: number }) => Promise<{ batchIndex: number; success: boolean; output: string }> } {
  return {
    run: async (batch) => ({ batchIndex: batch.index, success: true, output: '' }),
  };
}

/** 构造固定返回诊断的验证 runner（调用记录存外部数组便于断言） */
function makeVerifyRunner(sequence: CleanseDiagnostic[][][]): { runner: CleanseVerifyRunner; calls: CleanseVerifyChecker[] } {
  const calls: CleanseVerifyChecker[] = [];
  return {
    calls,
    runner: {
      run: async (checker) => {
        calls.push(checker);
        const round = calls.length - 1;
        const list = sequence[round] ?? sequence[sequence.length - 1] ?? [];
        return list.flat();
      },
    },
  };
}

describe('resolveVerifyCheckers 按语言分流', () => {
  it('按诊断语言映射到对应验证检查器并去重', () => {
    const checkers = resolveVerifyCheckers([
      makeDiagnostic({ rule: 'r', message: 'm', file: 'a.rs' }),
      makeDiagnostic({ rule: 'r', message: 'm', file: 'b.rs' }),
      makeDiagnostic({ rule: 'r', message: 'm', file: 'c.ts' }),
    ]);
    expect(checkers).toEqual([
      { checker: 'cargo-clippy', language: 'rust' },
      { checker: 'tsc', language: 'typescript' },
    ]);
  });

  it('项目级诊断回退到通用检查器', () => {
    const checkers = resolveVerifyCheckers([makeDiagnostic({ rule: 'r', message: 'm' })]);
    expect(checkers).toEqual([{ checker: 'jest', language: '' }]);
  });

  it('编译型语言映射到对应生态验证检查器（JVM/.NET/C++）', () => {
    const checkers = resolveVerifyCheckers([
      makeDiagnostic({ rule: 'r', message: 'm', file: 'src/Main.kt' }),
      makeDiagnostic({ rule: 'r', message: 'm', file: 'src/Program.cs' }),
      makeDiagnostic({ rule: 'r', message: 'm', file: 'src/main.cpp' }),
    ]);
    expect(checkers).toEqual([
      { checker: 'gradle', language: 'kotlin' },
      { checker: 'dotnet', language: 'csharp' },
      { checker: 'clang-tidy', language: 'cpp' },
    ]);
  });
});

describe('runRepairLoop 闭环', () => {
  it('零诊断直接收敛且不触发验证', async () => {
    const { runner, calls } = makeVerifyRunner([]);
    const result = await runRepairLoop({
      initialDiagnostics: [],
      executor: makePassExecutor(),
      verify: runner,
    });
    expect(result.status).toBe('clean');
    expect(result.rounds).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it('全过即收敛（一轮修复后验证零残留）', async () => {
    const { runner } = makeVerifyRunner([[[]]]);
    const result = await runRepairLoop({
      initialDiagnostics: [makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm' })],
      executor: makePassExecutor(),
      verify: runner,
    });
    expect(result.status).toBe('clean');
    expect(result.rounds).toHaveLength(1);
    expect(result.rounds[0].remaining).toEqual([]);
    expect(result.remainingDiagnostics).toEqual([]);
  });

  it('二轮未过即停并汇总（默认轮次上限）', async () => {
    // 每轮验证都留下一条新诊断（修复引入或未修掉）
    const { runner, calls } = makeVerifyRunner([
      [[makeDiagnostic({ file: 'a.ts', line: 9, rule: 'r-new', message: '新问题' })]],
      [[makeDiagnostic({ file: 'a.ts', line: 10, rule: 'r-still', message: '仍在' })]],
    ]);
    const result = await runRepairLoop({
      initialDiagnostics: [makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm' })],
      executor: makePassExecutor(),
      verify: runner,
    });
    expect(calls).toHaveLength(2);
    expect(result.status).toBe('unresolved');
    expect(result.rounds).toHaveLength(2);
    expect(result.remainingDiagnostics).toHaveLength(1);
    expect(result.remainingDiagnostics[0].rule).toBe('r-still');
  });

  it('maxRounds 可覆盖默认上限', async () => {
    const { runner, calls } = makeVerifyRunner([[[makeDiagnostic({ rule: 'r', message: 'm', file: 'a.ts' })]]]);
    const result = await runRepairLoop({
      initialDiagnostics: [makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm' })],
      executor: makePassExecutor(),
      verify: runner,
      maxRounds: 1,
    });
    expect(calls).toHaveLength(1);
    expect(result.status).toBe('unresolved');
    expect(result.rounds).toHaveLength(1);
  });

  it('轮次记录修复账目（修了什么/剩什么）', async () => {
    const initial = [makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm1' })];
    const { runner } = makeVerifyRunner([[[]]]);
    const result = await runRepairLoop({
      initialDiagnostics: initial,
      executor: makePassExecutor(),
      verify: runner,
    });
    expect(result.rounds[0].repaired.map((d) => d.rule)).toEqual(['r1']);
    expect(result.rounds[0].remaining).toEqual([]);
  });

  it('验证按轮次诊断语言分流调用对应检查器', async () => {
    const tracking: CleanseVerifyChecker[] = [];
    const trackedRunner: CleanseVerifyRunner = {
      run: async (checker) => {
        tracking.push(checker);
        return [];
      },
    };
    await runRepairLoop({
      initialDiagnostics: [
        makeDiagnostic({ file: 'a.rs', line: 1, rule: 'r1', message: 'm' }),
        makeDiagnostic({ file: 'b.ts', line: 1, rule: 'r2', message: 'm' }),
      ],
      executor: makePassExecutor(),
      verify: trackedRunner,
    });
    expect(tracking).toContainEqual({ checker: 'cargo-clippy', language: 'rust' });
    expect(tracking).toContainEqual({ checker: 'tsc', language: 'typescript' });
  });

  it('进度上报携带轮次信息', async () => {
    const { runner } = makeVerifyRunner([[[]]]);
    const events: CleanseProgressEvent[] = [];
    await runRepairLoop({
      initialDiagnostics: [makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm' })],
      executor: makePassExecutor(),
      verify: runner,
      onProgress: (event) => events.push({ ...event }),
    });
    expect(events.filter((e) => e.type === 'round-start')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'round-finish')).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'round-start', round: 1, totalDiagnostics: 1 });
    expect(events[events.length - 1]).toMatchObject({ type: 'round-finish', round: 1, remaining: 0, repaired: 1 });
  });

  it('不可定位诊断不进入修复派发，单独保留在汇总清单', async () => {
    const dispatched: number[] = [];
    const { runner } = makeVerifyRunner([[[]]]);
    const result = await runRepairLoop({
      initialDiagnostics: [
        makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: '可定位' }),
        makeDiagnostic({ rule: 'no-line', message: '项目级无行号' }),
      ],
      executor: {
        run: async (batch) => {
          dispatched.push(batch.index);
          return { batchIndex: batch.index, success: true, output: '' };
        },
      },
      verify: runner,
    });
    expect(dispatched).toHaveLength(1);
    expect(result.unlocatableDiagnostics.map((item) => item.rule)).toEqual(['no-line']);
    expect(result.remainingDiagnostics.map((item) => item.rule)).toEqual(['no-line']);
    expect(result.status).toBe('unresolved');
  });

  it('验证执行器失败即停止重试并保留失败上下文', async () => {
    const calls: CleanseVerifyChecker[] = [];
    const result = await runRepairLoop({
      initialDiagnostics: [makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm' })],
      executor: makePassExecutor(),
      verify: {
        run: async (checker) => {
          calls.push(checker);
          throw new Error('验证进程崩溃');
        },
      },
      maxRounds: 5,
    });
    expect(calls).toHaveLength(1);
    expect(result.rounds).toHaveLength(1);
    expect(result.rounds[0].verificationFailures?.[0]).toMatchObject({
      checker: 'tsc',
      error: '验证进程崩溃',
    });
    expect(result.rounds[0].verificationFailures?.[0].diagnostics).toHaveLength(1);
    expect(result.status).toBe('unresolved');
    expect(result.remainingDiagnostics).toHaveLength(1);
  });

  it('执行器返回的批次账目计入轮次结算', async () => {
    const { runner } = makeVerifyRunner([[[]]]);
    const result = await runRepairLoop({
      initialDiagnostics: [makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm' })],
      executor: {
        run: async (batch) => ({ batchIndex: batch.index, success: false, output: '', error: '执行失败' }),
      },
      verify: runner,
    });
    expect(result.rounds[0].dispatch.failedBatches).toEqual([0]);
    expect(result.rounds[0].dispatch.outcomes).toHaveLength(1);
  });
});
