/**
 * splitSummaryAbortCore 测试 — split-turn 兄弟摘要首错取消、等待全部 settle 后上抛、
 * 调用方预取消零请求、同步抛错捕获
 */
import { CompactionAbortError } from '../compactionAbortCore';
import { createSplitSummaryAbortGate, runSplitSummaryPair } from '../splitSummaryAbortCore';

describe('createSplitSummaryAbortGate', () => {
  it('首次 abort 记录原因并只生效一次', () => {
    const gate = createSplitSummaryAbortGate();
    const error = new Error('first');
    gate.abort(error);
    gate.abort(new Error('second'));
    expect(gate.aborted).toBe(true);
    expect(gate.reason).toBe(error);
    expect(gate.signal.aborted).toBe(true);
    gate.dispose();
  });

  it('转发调用方取消原因', () => {
    const caller = new AbortController();
    const gate = createSplitSummaryAbortGate({ signal: caller.signal });
    const reason = new Error('caller stop');
    caller.abort(reason);
    expect(gate.aborted).toBe(true);
    expect(gate.reason).toBe(reason);
    gate.dispose();
  });

  it('dispose 后不再转发调用方取消', () => {
    const caller = new AbortController();
    const gate = createSplitSummaryAbortGate({ signal: caller.signal });
    gate.dispose();
    caller.abort(new Error('after dispose'));
    expect(gate.aborted).toBe(false);
  });
});

describe('runSplitSummaryPair', () => {
  it('两路都成功时返回两路结果', async () => {
    const result = await runSplitSummaryPair({
      history: async () => 'H',
      turnPrefix: async () => 'T',
    });
    expect(result).toEqual({ history: 'H', turnPrefix: 'T' });
  });

  it('history 先失败时取消兄弟并以其原错误上抛', async () => {
    const historyError = new Error('history failed');
    let siblingAborted = false;
    let siblingReason: unknown;

    const run = runSplitSummaryPair({
      history: async () => {
        throw historyError;
      },
      turnPrefix: (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            siblingAborted = true;
            siblingReason = signal.reason;
            reject(signal.reason);
          });
        }),
    });

    await expect(run).rejects.toBe(historyError);
    expect(siblingAborted).toBe(true);
    expect(siblingReason).toBe(historyError);
  });

  it('turnPrefix 先失败时取消兄弟并以其原错误上抛', async () => {
    const turnPrefixError = new Error('turn prefix failed');
    let siblingAborted = false;
    let siblingReason: unknown;

    const run = runSplitSummaryPair({
      history: (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            siblingAborted = true;
            siblingReason = signal.reason;
            reject(signal.reason);
          });
        }),
      turnPrefix: async () => {
        throw turnPrefixError;
      },
    });

    await expect(run).rejects.toBe(turnPrefixError);
    expect(siblingAborted).toBe(true);
    expect(siblingReason).toBe(turnPrefixError);
  });

  it('调用方预取消时零请求并抛压缩取消错误', async () => {
    const caller = new AbortController();
    caller.abort(new Error('stop before start'));
    let calls = 0;

    await expect(
      runSplitSummaryPair({
        history: async () => {
          calls += 1;
          return 'H';
        },
        turnPrefix: async () => {
          calls += 1;
          return 'T';
        },
        signal: caller.signal,
      }),
    ).rejects.toBeInstanceOf(CompactionAbortError);
    expect(calls).toBe(0);
  });

  it('同步抛错也会被捕获并取消兄弟', async () => {
    const historyError = new Error('sync history');
    let siblingAborted = false;

    const run = runSplitSummaryPair({
      history: () => {
        throw historyError;
      },
      turnPrefix: (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            siblingAborted = true;
            reject(signal.reason);
          });
        }),
    });

    await expect(run).rejects.toBe(historyError);
    expect(siblingAborted).toBe(true);
  });

  it('两路都失败时保留先到的错误且各自只调用一次', async () => {
    const historyError = new Error('history');
    const turnPrefixError = new Error('turn prefix');
    let historyCalls = 0;
    let turnPrefixCalls = 0;

    let rejection: unknown = undefined;
    try {
      await runSplitSummaryPair({
        history: async () => {
          historyCalls += 1;
          throw historyError;
        },
        turnPrefix: async () => {
          turnPrefixCalls += 1;
          throw turnPrefixError;
        },
      });
    } catch (error) {
      rejection = error;
    }

    expect([historyError, turnPrefixError]).toContain(rejection);
    expect(historyCalls).toBe(1);
    expect(turnPrefixCalls).toBe(1);
  });
});
