/**
 * schedulerTurnRunner 单测：正文收敛、错误/超时、交互拒绝、派发失败与策略清理。
 */

import { runSchedulerTurn, type SchedulerTurnDeps } from '../schedulerTurnRunner';
import { createSchedulerHeadlessGate } from '../schedulerGate';
import type { IdeChatRpcResp } from '../../ideAsync/chatRpc';

/** 事件注入句柄 */
interface Harness {
  /** 依赖 */
  deps: SchedulerTurnDeps;
  /** 向线程事件总线注入事件 */
  emit: (payload: unknown) => void;
  /** 触发超时 */
  fireTimeout: () => void;
  /** RPC 调用记录 */
  calls: Array<{ action: string; args: unknown[] }>;
  /** 策略设置记录 */
  policies: Array<{ threadId: string; policy: unknown }>;
  /** 策略清理记录 */
  cleared: string[];
}

/** 构造测试依赖 */
function makeHarness(rpc: () => Promise<IdeChatRpcResp>): Harness {
  let sink: ((payload: unknown) => void) | null = null;
  let timeoutFn: (() => void) | null = null;
  const calls: Array<{ action: string; args: unknown[] }> = [];
  const policies: Array<{ threadId: string; policy: unknown }> = [];
  const cleared: string[] = [];
  const deps: SchedulerTurnDeps = {
    subscribe: (_threadId, handler) => {
      sink = handler;
      return () => {
        sink = null;
      };
    },
    runChatRpcAction: async (action, args) => {
      calls.push({ action, args });
      return rpc();
    },
    setHeadlessTurnPolicy: async (threadId, policy) => {
      policies.push({ threadId, policy });
    },
    clearHeadlessTurnPolicy: async (threadId) => {
      cleared.push(threadId);
    },
    createGate: async () => async () => ({ proceed: true }),
    scheduleTick: (fn) => {
      setTimeout(fn, 0);
    },
    scheduleTimeout: (fn) => {
      timeoutFn = fn;
      return 1;
    },
    clearTimer: () => {
      timeoutFn = null;
    },
  };
  return {
    deps,
    emit: (payload) => sink?.(payload),
    fireTimeout: () => timeoutFn?.(),
    calls,
    policies,
    cleared,
  };
}

/** 等待事件循环推进 */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('createSchedulerHeadlessGate', () => {
  it('拒绝所有工具调用', async () => {
    const gate = createSchedulerHeadlessGate();
    const decision = await gate('read_file', { path: 'x' });
    expect(decision.proceed).toBe(false);
  });
});

describe('runSchedulerTurn', () => {
  it('累计正文并在 done 后返回成功', async () => {
    const harness = makeHarness(async () => ({ ok: true }));
    const promise = runSchedulerTurn({
      threadId: 'thread-1',
      yunaWinId: 'scheduler-win',
      prompt: '生成日报',
      deps: harness.deps,
    });
    await flush();
    harness.emit({ type: 'delta', text: '日报' });
    harness.emit({ type: 'delta', text: '正文' });
    harness.emit({ type: 'done', text: '' });
    const result = await promise;
    expect(result).toEqual({ ok: true, text: '日报正文' });
    expect(harness.calls[0].action).toBe('chat:send');
    expect(harness.policies[0].threadId).toBe('thread-1');
    expect(harness.cleared).toEqual(['thread-1']);
  });

  it('忽略子代理增量并使用 done 文本兜底', async () => {
    const harness = makeHarness(async () => ({ ok: true }));
    const promise = runSchedulerTurn({
      threadId: 'thread-1',
      yunaWinId: 'scheduler-win',
      prompt: '生成日报',
      deps: harness.deps,
    });
    await flush();
    harness.emit({ type: 'delta', text: '子代理', agentId: 'sub-1' });
    harness.emit({ type: 'done', text: '完成文本' });
    const result = await promise;
    expect(result.text).toBe('完成文本');
  });

  it('error 事件返回失败', async () => {
    const harness = makeHarness(async () => ({ ok: true }));
    const promise = runSchedulerTurn({
      threadId: 'thread-1',
      yunaWinId: 'scheduler-win',
      prompt: '生成日报',
      deps: harness.deps,
    });
    await flush();
    harness.emit({ type: 'error', message: '模型错误' });
    const result = await promise;
    expect(result.ok).toBe(false);
    expect(result.error).toBe('模型错误');
  });

  it('超时返回 timedOut', async () => {
    const harness = makeHarness(async () => ({ ok: true }));
    const promise = runSchedulerTurn({
      threadId: 'thread-1',
      yunaWinId: 'scheduler-win',
      prompt: '生成日报',
      deps: harness.deps,
    });
    await flush();
    harness.fireTimeout();
    const result = await promise;
    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(true);
  });

  it('交互门自动拒绝', async () => {
    const harness = makeHarness(async () => ({ ok: true }));
    const promise = runSchedulerTurn({
      threadId: 'thread-1',
      yunaWinId: 'scheduler-win',
      prompt: '生成日报',
      deps: harness.deps,
    });
    await flush();
    harness.emit({ type: 'tool_approval_request', approvalId: 'ap-1' });
    await flush();
    expect(harness.calls.some((call) => call.action === 'agent:toolApprovalRespond')).toBe(
      true,
    );
    harness.emit({ type: 'done', text: '完成' });
    await promise;
  });

  it('chat:send 返回失败时立即失败', async () => {
    const harness = makeHarness(async () => ({ ok: false, error: 'send-failed' }));
    const result = await runSchedulerTurn({
      threadId: 'thread-1',
      yunaWinId: 'scheduler-win',
      prompt: '生成日报',
      deps: harness.deps,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('send-failed');
    expect(harness.cleared).toEqual(['thread-1']);
  });
});
