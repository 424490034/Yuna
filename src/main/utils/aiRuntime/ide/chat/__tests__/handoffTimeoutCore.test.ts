/**
 * @jest-environment node
 */
// info handoff 超时/取消单测：成功直返 / 配置超时按失败 / 调用方取消不误判 / 预取消零请求

import { CompactionAbortError } from '../compactionAbortCore';
import {
  HandoffTimeoutError,
  isHandoffTimeout,
  runHandoffWithTimeout,
} from '../handoffTimeoutCore';

/** 等待取消信号并拒绝的请求替身 */
function rejectOnAbort(): (signal: AbortSignal) => Promise<never> {
  return (signal) =>
    new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    });
}

describe('runHandoffWithTimeout', () => {
  it('成功时直接返回结果', async () => {
    await expect(
      runHandoffWithTimeout({ fallbackTimeoutMs: 1000, run: async () => 'ok' }),
    ).resolves.toBe('ok');
  });

  it('配置正秒数覆盖默认超时，超时按失败上抛且不算取消', async () => {
    const run = runHandoffWithTimeout({
      configuredSeconds: 0.02,
      fallbackTimeoutMs: 5000,
      run: rejectOnAbort(),
    });
    let error: unknown;
    try {
      await run;
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(HandoffTimeoutError);
    expect(isHandoffTimeout(error)).toBe(true);
    expect(error instanceof CompactionAbortError).toBe(false);
  });

  it('调用方取消上抛压缩取消错误且不误判超时', async () => {
    const controller = new AbortController();
    const run = runHandoffWithTimeout({
      fallbackTimeoutMs: 5000,
      signal: controller.signal,
      run: rejectOnAbort(),
    });
    controller.abort();
    let error: unknown;
    try {
      await run;
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(CompactionAbortError);
    expect(isHandoffTimeout(error)).toBe(false);
  });

  it('调用方预取消时零请求', async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    let error: unknown;
    try {
      await runHandoffWithTimeout({
        fallbackTimeoutMs: 1000,
        signal: controller.signal,
        run: async () => {
          calls += 1;
          return 'ok';
        },
      });
    } catch (caught) {
      error = caught;
    }
    expect(calls).toBe(0);
    expect(error).toBeInstanceOf(CompactionAbortError);
  });

  it('配置 0 时回落调用方默认超时', async () => {
    const run = runHandoffWithTimeout({
      configuredSeconds: 0,
      fallbackTimeoutMs: 20,
      run: rejectOnAbort(),
    });
    let error: unknown;
    try {
      await run;
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(HandoffTimeoutError);
  });
});
