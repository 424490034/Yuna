/**
 * 流式分发与文件所有权单测（CL2）
 * 覆盖：同文件迟到诊断归属原代理、所有权释放后重派、暂停/恢复、取消保留未派发诊断、并发上限
 */
import { createCleanseStreamDispatcher } from '../streamDispatchCore';
import type { CleanseOwnershipConflict } from '../streamDispatchTypes';
import type { CleanseDiagnostic, CleanseRepairBatch, CleanseRepairExecutor } from '../types';

/** 构造诊断 */
function makeDiagnostic(file: string, line: number, rule: string): CleanseDiagnostic {
  return { checker: 'tsc', file, line, rule, severity: 'warning', message: `msg-${rule}` };
}

/** 等待一次微任务/宏任务让调度泵推进 */
function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** 可由测试手动结算的执行器（观察批次与并发） */
function makeControlledExecutor(): {
  executor: CleanseRepairExecutor;
  runs: Array<{ batch: CleanseRepairBatch; settle: (success?: boolean) => void }>;
} {
  const runs: Array<{ batch: CleanseRepairBatch; settle: (success?: boolean) => void }> = [];
  const executor: CleanseRepairExecutor = {
    run: (batch) =>
      new Promise((resolve) => {
        runs.push({
          batch,
          settle: (success = true) => resolve({ batchIndex: batch.index, success, output: '' }),
        });
      }),
  };
  return { executor, runs };
}

describe('createCleanseStreamDispatcher', () => {
  it('同文件迟到诊断经 followUp 归属原代理，不新开批次', async () => {
    const { executor, runs } = makeControlledExecutor();
    const followUps: Array<{ worker: number; count: number }> = [];
    const conflicts: CleanseOwnershipConflict[] = [];
    const dispatcher = createCleanseStreamDispatcher({
      executor,
      maxConcurrency: 1,
      onConflict: (conflict) => conflicts.push(conflict),
      followUp: async (worker, diagnostics) => {
        followUps.push({ worker, count: diagnostics.length });
        return true;
      },
    });
    dispatcher.push([makeDiagnostic('src/a.ts', 1, 'r1')]);
    await flush();
    expect(runs).toHaveLength(1);
    dispatcher.push([makeDiagnostic('src/a.ts', 2, 'r2')]);
    await flush();
    expect(runs).toHaveLength(1);
    expect(followUps).toEqual([{ worker: 1, count: 1 }]);
    expect(conflicts).toEqual([{ file: 'src/a.ts', worker: 1, action: 'steered' }]);
    runs[0].settle();
    const result = await dispatcher.done();
    expect(result.batches).toHaveLength(1);
    expect(result.outcomes).toHaveLength(1);
  });

  it('无 followUp 时迟到诊断先挂账，所有权释放后重派新代理', async () => {
    const { executor, runs } = makeControlledExecutor();
    const conflicts: CleanseOwnershipConflict[] = [];
    const dispatcher = createCleanseStreamDispatcher({
      executor,
      maxConcurrency: 1,
      onConflict: (conflict) => conflicts.push(conflict),
    });
    dispatcher.push([makeDiagnostic('src/a.ts', 1, 'r1')]);
    await flush();
    dispatcher.push([makeDiagnostic('src/a.ts', 2, 'r2')]);
    await flush();
    // info 原代理未释放前不得并发派发同文件
    expect(runs).toHaveLength(1);
    expect(conflicts[0]?.action).toBe('requeued');
    runs[0].settle();
    await flush();
    expect(runs).toHaveLength(2);
    expect(runs[1].batch.diagnostics.map((item) => item.line)).toEqual([2]);
    runs[1].settle();
    const result = await dispatcher.done();
    expect(result.batches).toHaveLength(2);
    expect(result.pending).toEqual([]);
  });

  it('暂停后不派发，恢复后继续', async () => {
    const { executor, runs } = makeControlledExecutor();
    const dispatcher = createCleanseStreamDispatcher({ executor, maxConcurrency: 1 });
    dispatcher.control.pause();
    dispatcher.push([makeDiagnostic('src/a.ts', 1, 'r1')]);
    await flush();
    expect(runs).toHaveLength(0);
    dispatcher.control.resume();
    await flush();
    expect(runs).toHaveLength(1);
    runs[0].settle();
    await dispatcher.done();
  });

  it('取消后停止派发并保留未派发诊断', async () => {
    const { executor, runs } = makeControlledExecutor();
    const dispatcher = createCleanseStreamDispatcher({ executor, maxConcurrency: 1 });
    dispatcher.control.pause();
    dispatcher.push([makeDiagnostic('src/a.ts', 1, 'r1')]);
    dispatcher.control.cancel();
    const result = await dispatcher.done();
    expect(result.aborted).toBe(true);
    expect(runs).toHaveLength(0);
    expect(result.pending).toHaveLength(1);
  });

  it('并发上限约束在跑批次数，释放后补位', async () => {
    const { executor, runs } = makeControlledExecutor();
    const dispatcher = createCleanseStreamDispatcher({ executor, maxConcurrency: 2 });
    dispatcher.push([makeDiagnostic('src/a.ts', 1, 'r1'), makeDiagnostic('src/b.ts', 1, 'r2')]);
    await flush();
    expect(runs).toHaveLength(2);
    dispatcher.push([makeDiagnostic('src/c.ts', 1, 'r3')]);
    await flush();
    // info 槽位占满时新诊断留在队列
    expect(runs).toHaveLength(2);
    runs[0].settle();
    await flush();
    expect(runs).toHaveLength(3);
    runs[1].settle();
    runs[2].settle();
    const result = await dispatcher.done();
    expect(result.batches).toHaveLength(3);
    expect(result.outcomes).toHaveLength(3);
  });

  it('重复诊断去重（同一键只派发一次）', async () => {
    const { executor, runs } = makeControlledExecutor();
    const dispatcher = createCleanseStreamDispatcher({ executor, maxConcurrency: 1 });
    const diagnostic = makeDiagnostic('src/a.ts', 1, 'r1');
    dispatcher.push([diagnostic, { ...diagnostic }]);
    await flush();
    expect(runs[0].batch.diagnosticCount).toBe(1);
    runs[0].settle();
    await dispatcher.done();
  });
});
