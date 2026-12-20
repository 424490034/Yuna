/** @jest-environment node */
// info 工具执行统一超时竞速单测：完成 / 超时 / 取消 / 失败四态与清理
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import {
  DEFAULT_TOOL_EXECUTE_TIMEOUT_MS,
  TOOL_EXECUTE_TIMEOUT_ENV_KEY,
  raceToolExecuteWithTimeout,
  resolveToolExecuteTimeoutMs,
} from '../toolExecuteTimeoutCore';

describe('resolveToolExecuteTimeoutMs', () => {
  const original = process.env[TOOL_EXECUTE_TIMEOUT_ENV_KEY];

  afterEach(() => {
    if (original === undefined) {
      delete process.env[TOOL_EXECUTE_TIMEOUT_ENV_KEY];
    } else {
      process.env[TOOL_EXECUTE_TIMEOUT_ENV_KEY] = original;
    }
  });

  it('默认 60s', () => {
    delete process.env[TOOL_EXECUTE_TIMEOUT_ENV_KEY];
    expect(DEFAULT_TOOL_EXECUTE_TIMEOUT_MS).toBe(60_000);
    expect(resolveToolExecuteTimeoutMs()).toBe(60_000);
  });

  it('显式覆盖优先于环境变量', () => {
    process.env[TOOL_EXECUTE_TIMEOUT_ENV_KEY] = '1234';
    expect(resolveToolExecuteTimeoutMs(50)).toBe(50);
  });

  it('环境变量可配且非法值回退默认', () => {
    process.env[TOOL_EXECUTE_TIMEOUT_ENV_KEY] = '4321';
    expect(resolveToolExecuteTimeoutMs()).toBe(4321);
    process.env[TOOL_EXECUTE_TIMEOUT_ENV_KEY] = 'not-a-number';
    expect(resolveToolExecuteTimeoutMs()).toBe(60_000);
  });
});

describe('raceToolExecuteWithTimeout', () => {
  it('执行完成 → completed 透传真实值', async () => {
    const outcome = await raceToolExecuteWithTimeout({
      execute: async () => 'ok',
      timeoutMs: 1_000,
    });
    expect(outcome).toEqual({ kind: 'completed', value: 'ok' });
  });

  it('超时 → timeout，并向工具下发 abort', async () => {
    let toolSignal: AbortSignal | undefined;
    const outcome = await raceToolExecuteWithTimeout({
      execute: (signal) => {
        toolSignal = signal;
        return new Promise<string>((resolve) => {
          signal.addEventListener('abort', () => resolve('aborted'), { once: true });
        });
      },
      timeoutMs: 5,
    });
    expect(outcome).toEqual({ kind: 'timeout', timeoutMs: 5 });
    expect(toolSignal?.aborted).toBe(true);
  });

  it('外部取消 → cancelled，并向工具下发 abort', async () => {
    const controller = new AbortController();
    let toolSignal: AbortSignal | undefined;
    const pending = raceToolExecuteWithTimeout({
      execute: (signal) => {
        toolSignal = signal;
        return new Promise<string>((resolve) => {
          signal.addEventListener('abort', () => resolve('cancelled'), { once: true });
        });
      },
      timeoutMs: 1_000,
      signal: controller.signal,
    });
    controller.abort();
    await expect(pending).resolves.toEqual({ kind: 'cancelled' });
    expect(toolSignal?.aborted).toBe(true);
  });

  it('执行失败 → failed 透传原始错误', async () => {
    const error = new Error('boom');
    const outcome = await raceToolExecuteWithTimeout({
      execute: async () => {
        throw error;
      },
      timeoutMs: 1_000,
    });
    expect(outcome).toEqual({ kind: 'failed', error });
  });

  it('结算后清理定时器（fake timer 计数归零）', async () => {
    jest.useFakeTimers();
    try {
      const pending = raceToolExecuteWithTimeout({
        execute: (signal) => new Promise<string>((resolve) => {
          signal.addEventListener('abort', () => resolve('aborted'), { once: true });
        }),
        timeoutMs: 1_000,
      });
      // info 超时定时器在途
      expect(jest.getTimerCount()).toBe(1);
      await jest.advanceTimersByTimeAsync(1_000);
      await expect(pending).resolves.toEqual({ kind: 'timeout', timeoutMs: 1_000 });
      // info 超时结算后已 clearTimeout
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('超时后仍等待工具收尾，不遗留继续运行的后台 Promise', async () => {
    let settled = false;
    const outcome = await raceToolExecuteWithTimeout({
      execute: (signal) => new Promise<string>((resolve) => {
        signal.addEventListener('abort', () => {
          setTimeout(() => {
            settled = true;
            resolve('quiesced');
          }, 2);
        }, { once: true });
      }),
      timeoutMs: 5,
    });
    expect(outcome).toEqual({ kind: 'timeout', timeoutMs: 5 });
    expect(settled).toBe(true);
  });
});
