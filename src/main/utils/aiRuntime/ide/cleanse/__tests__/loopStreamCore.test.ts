/**
 * loopCore 流式诊断单测（CL2）
 * 覆盖：诊断分批到达即派发、同文件迟到诊断归属、分发控制器暂停/恢复外露
 */
import { runRepairLoop } from '../loopCore';
import type {
  CleanseDiagnostic,
  CleanseProgressEvent,
  CleanseRepairBatch,
  CleanseRepairExecutor,
  CleanseVerifyChecker,
  CleanseVerifyRunner,
} from '../types';

/** 构造诊断（缺省字段兜底） */
function makeDiagnostic(partial: Partial<CleanseDiagnostic> & { rule: string; message: string }): CleanseDiagnostic {
  return { checker: 'tsc', severity: 'warning', ...partial };
}

/** 构造固定返回诊断的验证 runner（按调用次序取序列） */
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

/** 等待一次宏任务让调度泵推进 */
function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('runRepairLoop 流式诊断（CL2）', () => {
  it('诊断分批到达即派发；同文件迟到诊断在归属释放后才重派，不并发改同文件', async () => {
    const batches: CleanseRepairBatch[] = [];
    let releaseFirst: () => void = () => undefined;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const executor: CleanseRepairExecutor = {
      run: async (batch) => {
        batches.push(batch);
        if (batches.length === 1) await firstGate;
        return { batchIndex: batch.index, success: true, output: '' };
      },
    };
    const { runner } = makeVerifyRunner([[[]]]);
    const events: CleanseProgressEvent[] = [];
    const result = await runRepairLoop({
      initialDiagnostics: [],
      executor,
      verify: runner,
      maxRounds: 1,
      onProgress: (event) => events.push({ ...event }),
      collectDiagnostics: async (onBatch) => {
        onBatch([makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm' })]);
        await flush();
        onBatch([makeDiagnostic({ file: 'a.ts', line: 2, rule: 'r2', message: 'm' })]);
        await flush();
        // info 原代理未释放前不得出现第二个批次改同一文件
        expect(batches).toHaveLength(1);
        releaseFirst();
        await flush();
        return [];
      },
    });
    expect(batches).toHaveLength(2);
    expect(batches[1].diagnostics.map((item) => item.line)).toEqual([2]);
    expect(result.initialDiagnostics).toHaveLength(2);
    expect(result.status).toBe('clean');
    expect(result.rounds[0].repaired).toHaveLength(2);
    expect(events.some((event) => event.type === 'batch-start')).toBe(true);
  });

  it('分发控制器外露：暂停期间不派发，恢复后继续', async () => {
    const batches: CleanseRepairBatch[] = [];
    const executor: CleanseRepairExecutor = {
      run: async (batch) => {
        batches.push(batch);
        return { batchIndex: batch.index, success: true, output: '' };
      },
    };
    const { runner } = makeVerifyRunner([[[]]]);
    let pausedChecked = false;
    const result = await runRepairLoop({
      initialDiagnostics: [],
      executor,
      verify: runner,
      maxRounds: 1,
      onDispatchControl: (control) => {
        control.pause();
        setImmediate(() => {
          // info 暂停期间已入队但未派发
          expect(batches).toHaveLength(0);
          pausedChecked = true;
          control.resume();
        });
      },
      collectDiagnostics: async (onBatch) => {
        onBatch([makeDiagnostic({ file: 'a.ts', line: 1, rule: 'r1', message: 'm' })]);
        await flush();
        return [];
      },
    });
    expect(pausedChecked).toBe(true);
    expect(batches).toHaveLength(1);
    expect(result.status).toBe('clean');
  });
});
