/**
 * dispatchCore 单测 — 修复批次分发
 * 覆盖：分发与提示注入；失败回收；进度上报；并发上限；语言感知上下文；中止结算
 */
import { planBatches } from '../balanceCore';
import { buildRepairPrompt, dispatchBatches } from '../dispatchCore';
import type {
  CleanseDiagnostic,
  CleanseProgressEvent,
  CleanseRepairBatch,
  CleanseRepairExecutor,
} from '../types';

/** 构造诊断（缺省字段兜底） */
function makeDiagnostic(partial: Partial<CleanseDiagnostic> & { rule: string; message: string }): CleanseDiagnostic {
  return { checker: 'tsc', severity: 'warning', ...partial };
}

/** 构造两文件各 3 条诊断的批次（诊断上限 4 迫使每文件独立成批） */
function makeBatches(): CleanseRepairBatch[] {
  const diagnostics = [
    ...Array.from({ length: 3 }, (_, i) => makeDiagnostic({ file: 'a.ts', line: i + 1, rule: `r${i}`, message: 'm' })),
    ...Array.from({ length: 3 }, (_, i) => makeDiagnostic({ file: 'b.ts', line: i + 1, rule: `r${i}`, message: 'm' })),
  ];
  return planBatches(diagnostics, { maxDiagnosticsPerBatch: 4 });
}

/** 记录调用轨迹的 fake 执行器 */
function makeFakeExecutor(options?: { failBatch?: number[]; rejectBatch?: number[] }): {
  executor: CleanseRepairExecutor;
  seenBatches: CleanseRepairBatch[];
} {
  const seenBatches: CleanseRepairBatch[] = [];
  const executor: CleanseRepairExecutor = {
    run: async (batch) => {
      seenBatches.push(batch);
      if (options?.rejectBatch?.includes(batch.index)) {
        throw new Error(`批次 ${batch.index} 基建崩溃`);
      }
      if (options?.failBatch?.includes(batch.index)) {
        return { batchIndex: batch.index, success: false, error: '修复未完成', output: '' };
      }
      return { batchIndex: batch.index, success: true, output: 'done' };
    },
  };
  return { executor, seenBatches };
}

describe('dispatchBatches', () => {
  it('空批次直接返回空结果且不调用执行器', async () => {
    const { executor, seenBatches } = makeFakeExecutor();
    const result = await dispatchBatches([], executor);
    expect(result.outcomes).toEqual([]);
    expect(result.failedBatches).toEqual([]);
    expect(seenBatches).toHaveLength(0);
  });

  it('全部批次派发执行并产出成功账目', async () => {
    const batches = makeBatches();
    const { executor, seenBatches } = makeFakeExecutor();
    const result = await dispatchBatches(batches, executor);
    expect(seenBatches).toHaveLength(2);
    expect(result.outcomes).toHaveLength(2);
    expect(result.outcomes.every((o) => o.success)).toBe(true);
    expect(result.failedBatches).toEqual([]);
    expect(result.aborted).toBe(false);
  });

  it('单批失败不影响他批（失败回收）', async () => {
    const batches = makeBatches();
    const { executor } = makeFakeExecutor({ failBatch: [0], rejectBatch: [1] });
    const result = await dispatchBatches(batches, executor);
    expect(result.outcomes).toHaveLength(2);
    expect(result.outcomes[0].success).toBe(false);
    expect(result.outcomes[0].error).toContain('修复未完成');
    expect(result.outcomes[1].success).toBe(false);
    expect(result.outcomes[1].error).toContain('基建崩溃');
    expect(result.failedBatches).toEqual([0, 1]);
    expect(result.aborted).toBe(false);
  });

  it('并发上限生效（同时在跑的批次不超过上限）', async () => {
    const batches = makeBatches();
    let active = 0;
    let peak = 0;
    const executor: CleanseRepairExecutor = {
      run: async (batch) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 10));
        active -= 1;
        return { batchIndex: batch.index, success: true, output: '' };
      },
    };
    await dispatchBatches(batches, executor, { maxConcurrency: 1 });
    expect(peak).toBe(1);
  });

  it('进度上报：开始与完成事件成对且负载计数正确', async () => {
    const batches = makeBatches();
    const { executor } = makeFakeExecutor();
    const events: CleanseProgressEvent[] = [];
    await dispatchBatches(batches, executor, {
      maxConcurrency: 2,
      onProgress: (event) => events.push({ ...event }),
    });
    const starts = events.filter((e) => e.type === 'batch-start');
    const finishes = events.filter((e) => e.type === 'batch-finish');
    expect(starts).toHaveLength(2);
    expect(finishes).toHaveLength(2);
    expect(starts[0]).toMatchObject({ type: 'batch-start', totalBatches: 2, round: 1 });
    expect(finishes[0].activeAfter).toBeLessThan(finishes[0].activeBefore);
  });

  it('中止信号触发后不再派发新批次', async () => {
    const batches = makeBatches();
    const seenBatches: CleanseRepairBatch[] = [];
    const controller = new AbortController();
    const executor: CleanseRepairExecutor = {
      run: async (batch) => {
        seenBatches.push(batch);
        controller.abort();
        return { batchIndex: batch.index, success: true, output: '' };
      },
    };
    const result = await dispatchBatches(batches, executor, {
      maxConcurrency: 1,
      signal: controller.signal,
    });
    expect(seenBatches).toHaveLength(1);
    expect(result.aborted).toBe(true);
  });

  it('不同语言诊断注入对应修复上下文', async () => {
    const rustPrompt = buildRepairPrompt([
      makeDiagnostic({ file: 'a.rs', line: 2, rule: 'clippy::needless_borrow', message: 'm', language: 'rust' }),
    ]);
    const pythonPrompt = buildRepairPrompt([
      makeDiagnostic({ file: 'a.py', line: 2, rule: 'F401', message: 'm' }),
    ]);
    expect(rustPrompt).toContain('Rust');
    expect(rustPrompt).toContain('a.rs:2');
    expect(pythonPrompt).toContain('Python');
    expect(pythonPrompt).not.toContain('Rust');
  });
});
