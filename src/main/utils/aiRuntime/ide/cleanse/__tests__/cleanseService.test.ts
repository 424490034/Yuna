/**
 * cleanseService 单测 — 触发入口与进度事件挂接（AG7b + AG6）
 * 覆盖：入参校验 → 发现 → 循环 → 报告事件序列；运行中状态查询；失败回收。
 * 全程注入 fake 发现/执行器/事件推送，不起真实子进程与子代理。
 */

import {
  getCleanseRunSnapshot,
  startCleanseRun,
  type CleanseRunSnapshot,
  type CleanseServiceDeps,
} from '../cleanseService';
import type { CleanseDiagnostic, CleanseProgressEvent } from '../types';
import type { CleanseDiscoveryResult } from '../cleanseTypes';

/** 构造诊断 */
function makeDiagnostic(file: string, rule: string): CleanseDiagnostic {
  return { checker: 'tsc', file, line: 1, rule, severity: 'error', message: `msg-${rule}`, language: 'typescript' };
}

/** 轮询等待快照进入终态（异步运行收尾） */
async function waitForRun(runId: string): Promise<CleanseRunSnapshot> {
  for (let i = 0; i < 50; i += 1) {
    const snapshot = getCleanseRunSnapshot(runId);
    if (snapshot && snapshot.status !== 'running') {
      return snapshot;
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('cleanse run not settled');
}

/** 构造注入依赖（事件/轮次记录外露便于断言） */
function makeDeps(): CleanseServiceDeps & {
  events: Array<Record<string, unknown>>;
  discovered: number;
} {
  const events: Array<Record<string, unknown>> = [];
  return {
    events,
    discovered: 0,
    threadExists: () => true,
    pushEvent: (payload) => {
      events.push(payload);
    },
    discoverCheckers: async () => {
      return [] as unknown as Awaited<ReturnType<NonNullable<CleanseServiceDeps['discoverCheckers']>>>;
    },
    buildExecutor: () => ({
      run: async (batch) => ({ batchIndex: batch.index, success: true, output: '' }),
    }),
    buildVerifyRunner: () => ({
      run: async () => [] as CleanseDiagnostic[],
    }),
  };
}

describe('startCleanseRun 入参校验', () => {
  it('缺工作区根拒绝', async () => {
    const deps = makeDeps();
    const res = await startCleanseRun(deps, { workspaceRoot: '', threadId: 't1' });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('invalid-cleanse-payload');
  });

  it('线程不存在拒绝', async () => {
    const deps = makeDeps();
    deps.threadExists = () => false;
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't-none' });
    expect(res.ok).toBe(false);
    expect(res.error).toBe('thread-not-found');
  });

  it('同线程已有运行中任务拒绝重复启动', async () => {
    const deps = makeDeps();
    deps.discoverCheckers = async () => {
      // info 人为挂起发现阶段：第一个 run 停留在 running（结束后 finally 释放互斥）
      await new Promise(() => undefined);
      return [];
    };
    const first = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't-hang' });
    expect(first.ok).toBe(true);
    const second = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't-hang' });
    expect(second.ok).toBe(false);
    expect(second.error).toBe('cleanse-run-in-flight');
  });
});

describe('startCleanseRun 报告落库', () => {
  it('完成时把报告文案追加到会话流（事件之外的持久记录）', async () => {
    const deps = makeDeps();
    const appended: string[] = [];
    deps.appendResult = (_threadId, text) => {
      appended.push(text);
    };
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't1' });
    expect(res.ok).toBe(true);
    await waitForRun(res.runId ?? '');
    expect(appended).toHaveLength(1);
    expect(appended[0]).toContain('清理修复');
  });
});

describe('startCleanseRun 端到端（注入 fake 循环）', () => {
  it('零诊断直接收敛：推送 started/progress(clean)/report 事件序列', async () => {
    const deps = makeDeps();
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't1' });
    expect(res.ok).toBe(true);
    expect(typeof res.runId).toBe('string');
    await waitForRun(res.runId ?? '');
    const types = deps.events.map((event) => event.type);
    expect(types[0]).toBe('cleanse_started');
    expect(types).toContain('cleanse_report');
    const reportEvent = deps.events.find((event) => event.type === 'cleanse_report');
    expect(reportEvent).toMatchObject({ threadId: 't1' });
    const report = (reportEvent as { report?: { status?: string; totalInitial?: number } }).report;
    expect(report?.status).toBe('clean');
    expect(report?.totalInitial).toBe(0);
    const snapshot = getCleanseRunSnapshot(res.runId ?? '');
    expect(snapshot?.status).toBe('done');
  });

  it('一轮修复全过：进度事件含 round-start/round-finish 与报告账目', async () => {
    const deps = makeDeps();
    // info fake 初始诊断：service 需要外部供给初始诊断（发现检查器后跑检查器产出）
    deps.buildExecutor = () => ({
      run: async (batch) => ({ batchIndex: batch.index, success: true, output: '' }),
    });
    deps.buildVerifyRunner = () => ({
      run: async () => [],
    });
    const initial: CleanseDiagnostic[] = [makeDiagnostic('src/a.ts', 'TS2322')];
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't2', initialDiagnostics: initial });
    expect(res.ok).toBe(true);
    await waitForRun(res.runId ?? '');
    const progressEvents = deps.events.filter((event) => event.type === 'cleanse_progress');
    const inner = progressEvents.map((event) => (event as { event: CleanseProgressEvent }).event);
    expect(inner.some((item) => item.type === 'round-start')).toBe(true);
    expect(inner.some((item) => item.type === 'round-finish')).toBe(true);
    const reportEvent = deps.events.find((event) => event.type === 'cleanse_report') as {
      report?: { status?: string; totalRepaired?: number };
    };
    expect(reportEvent.report?.status).toBe('clean');
    expect(reportEvent.report?.totalRepaired).toBe(1);
  });

  it('轮次上限仍有残留：unresolved 报告含残留明细', async () => {
    const deps = makeDeps();
    const initial: CleanseDiagnostic[] = [makeDiagnostic('src/a.ts', 'TS2322')];
    // info 验证器持续回报同一条残留：修复无效
    deps.buildVerifyRunner = () => ({
      run: async () => initial,
    });
    const res = await startCleanseRun(deps, {
      workspaceRoot: 'D:/proj',
      threadId: 't3',
      initialDiagnostics: initial,
      maxRounds: 2,
    });
    expect(res.ok).toBe(true);
    await waitForRun(res.runId ?? '');
    const reportEvent = deps.events.find((event) => event.type === 'cleanse_report') as {
      report?: { status?: string; totalRemaining?: number };
    };
    expect(reportEvent.report?.status).toBe('unresolved');
    expect(reportEvent.report?.totalRemaining).toBe(1);
  });

  it('发现阶段异常：运行态转 failed 并推送失败事件', async () => {
    const deps = makeDeps();
    deps.discoverCheckers = async () => {
      throw new Error('扫描失败');
    };
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't4' });
    expect(res.ok).toBe(true);
    const snapshot = await waitForRun(res.runId ?? '');
    expect(snapshot.status).toBe('failed');
    expect(deps.events.some((event) => event.type === 'cleanse_failed')).toBe(true);
  });
});

describe('startCleanseRun 缺失检查器提示', () => {
  it('缺失检查器进入报告事件并写入会话文本（明确提示）', async () => {
    const deps = makeDeps();
    const appended: string[] = [];
    deps.appendResult = (_threadId, text) => {
      appended.push(text);
    };
    const skipped: CleanseDiscoveryResult = {
      checkers: [],
      skipped: [
        { label: 'cargo clippy (.)', language: 'Rust', reason: 'executable not found: cargo' },
      ],
    };
    deps.discoverSuite = async () => skipped;
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't-skip' });
    expect(res.ok).toBe(true);
    await waitForRun(res.runId ?? '');
    const reportEvent = deps.events.find((event) => event.type === 'cleanse_report') as {
      skipped?: Array<{ label: string; reason: string }>;
    };
    expect(reportEvent.skipped?.[0]?.label).toBe('cargo clippy (.)');
    expect(appended).toHaveLength(1);
    expect(appended[0]).toContain('cargo clippy (.)');
    expect(appended[0]).toContain('executable not found: cargo');
    expect(getCleanseRunSnapshot(res.runId ?? '')?.skipped).toHaveLength(1);
  });
});

describe('startCleanseRun 流式收集（CL2）', () => {
  it('未注入初始诊断时边收边派发：分批诊断各自成批', async () => {
    const deps = makeDeps();
    const checker = {
      id: 'jsts:tsc:.',
      label: 'tsc',
      language: 'TypeScript',
      root: '.',
      binary: 'tsc',
      binaries: ['tsc'],
      args: ['--noEmit'],
      verifyArgs: ['--noEmit'],
      parser: 'tsc' as const,
      command: 'tsc --noEmit',
    };
    deps.discoverSuite = async () => ({ checkers: [checker], skipped: [] });
    const dispatched: number[] = [];
    deps.buildExecutor = () => ({
      run: async (batch) => {
        dispatched.push(batch.diagnosticCount);
        return { batchIndex: batch.index, success: true, output: '' };
      },
    });
    deps.buildVerifyRunner = () => ({ run: async () => [] });
    deps.collectCheckerStream = async ({ onDiagnostics }) => {
      const first = [makeDiagnostic('src/a.ts', 'R1')];
      const second = [makeDiagnostic('src/b.ts', 'R2')];
      onDiagnostics(first);
      onDiagnostics(second);
      return { checks: [], diagnostics: [...first, ...second] };
    };
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't-stream' });
    await waitForRun(res.runId ?? '');
    expect(dispatched).toEqual([1, 1]);
    const reportEvent = deps.events.find((event) => event.type === 'cleanse_report') as {
      report?: { status?: string; totalInitial?: number; totalRepaired?: number };
    };
    expect(reportEvent.report?.status).toBe('clean');
    expect(reportEvent.report?.totalInitial).toBe(2);
    expect(reportEvent.report?.totalRepaired).toBe(2);
  });
});

describe('getCleanseRunSnapshot', () => {
  it('未知 runId 返回 null', () => {
    expect(getCleanseRunSnapshot('run-none')).toBeNull();
  });

  it('启动后可查询运行元信息', async () => {
    const deps = makeDeps();
    const res = await startCleanseRun(deps, { workspaceRoot: 'D:/proj', threadId: 't5' });
    const snapshot = getCleanseRunSnapshot(res.runId ?? '');
    expect(snapshot).toMatchObject({ threadId: 't5', workspaceRoot: 'D:/proj' });
  });
});
