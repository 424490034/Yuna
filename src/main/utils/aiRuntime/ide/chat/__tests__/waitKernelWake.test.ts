/**
 * waitKernelWake — 等待内核事件驱动唤醒测试。
 *
 * 覆盖：事件唤醒即时返回、结算窗口内多目标合并、同一结果只上报一次、
 * 取消唤醒、超时/中止/消息语义不回归。
 */

import { IdeAsyncJobManagerCore } from '../asyncJobManagerCore';
import {
  runWaitKernel,
  WaitLedger,
  type WaitWakeSource,
} from '../waitKernelCore';

/** 可手动触发的唤醒源 */
interface ManualWake {
  /** 供等待内核订阅的唤醒源 */
  source: WaitWakeSource;
  /** 触发一次唤醒事件 */
  fire: () => void;
}

/**
 * 构造可手动触发的唤醒源。
 * @returns 唤醒源与触发函数
 */
function createManualWake(): ManualWake {
  const listeners = new Set<() => void>();
  return {
    source: {
      subscribe(listener: () => void): () => void {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    fire: () => {
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

/** 延时工具 */
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

describe('runWaitKernel 事件唤醒', () => {
  it('结算事件直接唤醒，不等待轮询周期', async () => {
    const settled = new Set<string>();
    const wake = createManualWake();
    // info 25ms 后任务结算并触发唤醒，轮询间隔故意放大到 1s
    setTimeout(() => {
      settled.add('job-1');
      wake.fire();
    }, 25);
    const startedAt = Date.now();
    const result = await runWaitKernel({
      limitMs: 5_000,
      pollIntervalMs: 1_000,
      settleWindowMs: 1_500,
      isReady: () => settled.size > 0,
      settledIds: () => [...settled],
      isFullySettled: () => settled.size > 0,
      wake: wake.source,
    });
    expect(result.outcome).toBe('completed');
    expect(result.settledIds).toEqual(['job-1']);
    expect(Date.now() - startedAt).toBeLessThan(300);
  });

  it('结算窗口内多目标事件合并为一次结果', async () => {
    const settled = new Set<string>();
    const wake = createManualWake();
    setTimeout(() => {
      settled.add('job-1');
      wake.fire();
    }, 20);
    setTimeout(() => {
      settled.add('job-2');
      wake.fire();
    }, 60);
    const startedAt = Date.now();
    const result = await runWaitKernel({
      limitMs: 5_000,
      pollIntervalMs: 1_000,
      settleWindowMs: 500,
      isReady: () => settled.size > 0,
      settledIds: () => [...settled],
      isFullySettled: () => settled.size === 2,
      wake: wake.source,
    });
    expect(result.outcome).toBe('completed');
    expect(result.settledIds).toEqual(['job-1', 'job-2']);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(50);
    expect(Date.now() - startedAt).toBeLessThan(400);
  });

  it('同一结算结果跨两次等待只上报一次', async () => {
    const ledger = new WaitLedger();
    const wake = createManualWake();
    const settled = ['job-1'];
    const first = await runWaitKernel({
      limitMs: 1_000,
      isReady: () => true,
      settledIds: () => settled,
      isFullySettled: () => true,
      settleWindowMs: 200,
      ledger,
      wake: wake.source,
    });
    expect(first.settledIds).toEqual(['job-1']);
    const second = await runWaitKernel({
      limitMs: 1_000,
      isReady: () => true,
      settledIds: () => settled,
      isFullySettled: () => true,
      settleWindowMs: 200,
      ledger,
      wake: wake.source,
    });
    expect(second.settledIds).toEqual([]);
  });

  it('取消任务触发唤醒并结束等待', async () => {
    const mgr = new IdeAsyncJobManagerCore({
      onDeliver: async () => undefined,
      retentionMs: 60_000,
    });
    const job = mgr.register({
      threadId: 't1',
      label: 'never',
      run: () => new Promise<string>(() => undefined),
    });
    expect(job).not.toBeNull();
    const jobId = job!.id;
    const wake: WaitWakeSource = {
      subscribe: (listener) => mgr.subscribeJobs('t1', listener),
    };
    setTimeout(() => {
      mgr.cancel(jobId, 'test cancel');
    }, 25);
    const startedAt = Date.now();
    try {
      const result = await runWaitKernel({
        limitMs: 5_000,
        pollIntervalMs: 1_000,
        settleWindowMs: 500,
        isReady: () => mgr.get(jobId)?.status !== 'running',
        settledIds: () => [jobId],
        isFullySettled: () => mgr.get(jobId)?.status !== 'running',
        wake,
      });
      expect(result.outcome).toBe('completed');
      expect(result.settledIds).toEqual([jobId]);
      expect(Date.now() - startedAt).toBeLessThan(300);
    } finally {
      void mgr.dispose();
    }
  });

  it('任务结算通知订阅者', async () => {
    const mgr = new IdeAsyncJobManagerCore({
      onDeliver: async () => undefined,
      retentionMs: 60_000,
    });
    let woke = 0;
    const unsubscribe = mgr.subscribeJobs('t2', () => {
      woke += 1;
    });
    mgr.register({
      threadId: 't2',
      label: 'quick',
      run: async () => 'ok',
    });
    await delay(30);
    expect(woke).toBeGreaterThan(0);
    unsubscribe();
    void mgr.dispose();
  });
});

describe('runWaitKernel 语义不回归', () => {
  it('无事件时按等待上限超时', async () => {
    const wake = createManualWake();
    const result = await runWaitKernel({
      limitMs: 40,
      pollIntervalMs: 5,
      isReady: () => false,
      rung: 0,
      wake: wake.source,
    });
    expect(result.outcome).toBe('timeout');
  });

  it('中止信号立即结束等待', async () => {
    const wake = createManualWake();
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    const startedAt = Date.now();
    const result = await runWaitKernel({
      limitMs: 5_000,
      pollIntervalMs: 1_000,
      isReady: () => false,
      signal: controller.signal,
      wake: wake.source,
    });
    expect(result.outcome).toBe('aborted');
    expect(Date.now() - startedAt).toBeLessThan(300);
  });

  it('消息信号到达时按消息路径结束', async () => {
    const wake = createManualWake();
    const messageSignal = new AbortController();
    setTimeout(() => messageSignal.abort(), 25);
    const startedAt = Date.now();
    const result = await runWaitKernel({
      limitMs: 5_000,
      pollIntervalMs: 1_000,
      isReady: () => false,
      hasMessage: () => messageSignal.signal.aborted,
      messageSignal: messageSignal.signal,
      wake: wake.source,
    });
    expect(result.outcome).toBe('message');
    expect(Date.now() - startedAt).toBeLessThan(300);
  });
});
