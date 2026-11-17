/**
 * cleanseService 测试夹具（不入用例发现）
 * 提供诊断构造、异步运行等待与注入依赖骨架。
 */
import {
  getCleanseRunSnapshot,
  type CleanseRunSnapshot,
  type CleanseServiceDeps,
} from '../../cleanseService';
import type { CleanseDiagnostic } from '../../types';

/** 构造诊断 */
export function makeDiagnostic(file: string, rule: string): CleanseDiagnostic {
  return { checker: 'tsc', file, line: 1, rule, severity: 'error', message: `msg-${rule}`, language: 'typescript' };
}

/** 轮询等待快照进入终态（异步运行收尾） */
export async function waitForRun(runId: string): Promise<CleanseRunSnapshot> {
  for (let i = 0; i < 50; i += 1) {
    const snapshot = getCleanseRunSnapshot(runId);
    if (snapshot && snapshot.status !== 'running') {
      return snapshot;
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('cleanse run not settled');
}

/** 构造注入依赖（事件外露便于断言） */
export function makeDeps(): CleanseServiceDeps & { events: Array<Record<string, unknown>> } {
  const events: Array<Record<string, unknown>> = [];
  return {
    events,
    threadExists: () => true,
    pushEvent: (payload) => {
      events.push(payload);
    },
    discoverCheckers: async () => [],
    buildExecutor: () => ({
      run: async (batch) => ({ batchIndex: batch.index, success: true, output: '' }),
    }),
    buildVerifyRunner: () => ({
      run: async () => [] as CleanseDiagnostic[],
    }),
  };
}
