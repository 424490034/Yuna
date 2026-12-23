/**
 * useStreamingChatSubscription 清理修复事件接线（CL5）
 * 覆盖：cleanse_started/progress/report/failed 事件写入外部 store，状态卡/完成卡数据源成立。
 */
import { renderHook } from '@testing-library/react';
import { useStreamingChatSubscription } from '../../../../../../agent-chat/src/hooks/useStreamingChat';
import { clearCleanseRunState, readCleanseRunState } from '../../../../../../agent-chat/src/hooks/cleanseRunStore';

type SubscriptionRuntime = Parameters<typeof useStreamingChatSubscription>[0];

/** 构造最小订阅 runtime（仅清理事件路径所需字段） */
function buildRuntime(threadId: string) {
  let chatHandler: ((raw: unknown) => void) | null = null;
  const runtime = {
    shell: {
      subscribeChat: jest.fn((cb: (raw: unknown) => void) => {
        chatHandler = cb;
        return () => undefined;
      }),
    },
    currentIdRef: { current: threadId },
    ipcInFlightChatThreadIdRef: { current: new Set<string>() },
    ipcStreamNonceRef: { current: new Map<string, number>() },
    recoverPendingInteractions: jest.fn(),
  } as unknown as SubscriptionRuntime;
  return {
    runtime,
    /** 推送一条 chat 流事件 */
    push: (payload: unknown) => chatHandler?.(payload),
  };
}

describe('useStreamingChatSubscription 清理事件接线', () => {
  beforeEach(() => {
    clearCleanseRunState('thread-clean');
  });

  it('started/progress/report 事件依次收敛为完成快照', () => {
    const ctx = buildRuntime('thread-clean');
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({ type: 'cleanse_started', threadId: 'thread-clean', runId: 'run-1', workspaceRoot: 'D:/proj' });
    expect(readCleanseRunState('thread-clean')?.phase).toBe('running');

    ctx.push({
      type: 'cleanse_progress',
      threadId: 'thread-clean',
      runId: 'run-1',
      event: { type: 'round-start', round: 1, totalDiagnostics: 3 },
    });
    ctx.push({
      type: 'cleanse_progress',
      threadId: 'thread-clean',
      runId: 'run-1',
      event: {
        type: 'batch-start',
        round: 1,
        batchIndex: 0,
        totalBatches: 2,
        activeBefore: 0,
        activeAfter: 1,
      },
    });
    ctx.push({
      type: 'cleanse_progress',
      threadId: 'thread-clean',
      runId: 'run-1',
      event: { type: 'round-finish', round: 1, remaining: 1, repaired: 2 },
    });
    expect(readCleanseRunState('thread-clean')).toMatchObject({
      phase: 'running',
      round: 1,
      totalBatches: 2,
      repaired: 2,
      remaining: 1,
    });

    ctx.push({
      type: 'cleanse_report',
      threadId: 'thread-clean',
      runId: 'run-1',
      report: {
        status: 'unresolved',
        rounds: 1,
        totalInitial: 3,
        totalRepaired: 2,
        totalRemaining: 1,
        remainingDiagnostics: [],
        unlocatableDiagnostics: [{ checker: 'tsc', severity: 'error', message: '无行号' }],
        failureContexts: [{ stage: 'verify', checker: 'tsc', error: '验证失败' }],
      },
      skipped: [{ label: 'cargo clippy (.)', language: 'Rust', reason: 'executable not found' }],
    });
    expect(readCleanseRunState('thread-clean')).toMatchObject({
      phase: 'done',
      repaired: 2,
      remaining: 1,
      unlocatable: 1,
      failureCount: 1,
    });
  });

  it('failed 事件保留失败原因', () => {
    const ctx = buildRuntime('thread-clean');
    renderHook(() => useStreamingChatSubscription(ctx.runtime));
    ctx.push({ type: 'cleanse_started', threadId: 'thread-clean', runId: 'run-2', workspaceRoot: 'D:/proj' });
    ctx.push({ type: 'cleanse_failed', threadId: 'thread-clean', runId: 'run-2', error: '扫描失败' });
    expect(readCleanseRunState('thread-clean')).toMatchObject({ phase: 'failed', error: '扫描失败' });
  });
});
