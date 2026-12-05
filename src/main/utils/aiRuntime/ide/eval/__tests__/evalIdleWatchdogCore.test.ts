/**
 * @jest-environment node
 */
import { buildEvalSessionOptionsFromSettings } from '../evalSettingsSessionCore';
import { normalizeEvalSettings } from '../evalSettingsCore';
import {
  createEvalIdleWatchdog,
  runCellWithIdleWatchdog,
} from '../evalIdleWatchdogCore';
import {
  DEFAULT_EVAL_IDLE_TIMEOUT_MS,
  EVAL_IDLE_TIMEOUT_BOUNDS,
  readEvalIdleTimeoutEnv,
  resolveEvalIdleTimeoutMs,
} from '../evalLimitsCore';
import { buildIdleTimeoutResult } from '../evalResultCore';
import type { EvalCellResult } from '../evalTypes';

// 构造成功结果
function okResult(cellId: string): EvalCellResult {
  return { cellId, status: 'ok', durationMs: 0 };
}

// 构造取消结果，模拟内核收到中止信号后的响应
function cancelledResult(cellId: string): EvalCellResult {
  return { cellId, status: 'cancelled', stopReason: 'cancelled', durationMs: 0 };
}

describe('resolveEvalIdleTimeoutMs', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('默认、关闭与边界钳制', () => {
    expect(resolveEvalIdleTimeoutMs(undefined)).toBe(DEFAULT_EVAL_IDLE_TIMEOUT_MS);
    expect(resolveEvalIdleTimeoutMs(Number.NaN)).toBe(DEFAULT_EVAL_IDLE_TIMEOUT_MS);
    expect(resolveEvalIdleTimeoutMs(0)).toBe(0);
    expect(resolveEvalIdleTimeoutMs(-1)).toBe(0);
    expect(resolveEvalIdleTimeoutMs(EVAL_IDLE_TIMEOUT_BOUNDS.min - 1)).toBe(
      EVAL_IDLE_TIMEOUT_BOUNDS.min,
    );
    expect(resolveEvalIdleTimeoutMs(EVAL_IDLE_TIMEOUT_BOUNDS.max + 1)).toBe(
      EVAL_IDLE_TIMEOUT_BOUNDS.max,
    );
    expect(resolveEvalIdleTimeoutMs(1234.9)).toBe(1234);
  });

  it('环境变量读取覆盖值', () => {
    expect(readEvalIdleTimeoutEnv({ YUNA_EVAL_IDLE_TIMEOUT_MS: '1234' })).toBe(1234);
    expect(readEvalIdleTimeoutEnv({ YUNA_EVAL_IDLE_TIMEOUT_MS: '' })).toBeUndefined();
    expect(readEvalIdleTimeoutEnv({ YUNA_EVAL_IDLE_TIMEOUT_MS: 'oops' })).toBeUndefined();
    expect(readEvalIdleTimeoutEnv({})).toBeUndefined();
  });

  it('环境变量优先于设置生成会话选项', () => {
    const previous = process.env.YUNA_EVAL_IDLE_TIMEOUT_MS;
    process.env.YUNA_EVAL_IDLE_TIMEOUT_MS = '4321';
    try {
      const settings = normalizeEvalSettings({ enabled: true, idleTimeoutMs: 9000 });
      const options = buildEvalSessionOptionsFromSettings({ settings });
      expect(options.idleTimeoutMs).toBe(4321);
    } finally {
      if (previous === undefined) {
        delete process.env.YUNA_EVAL_IDLE_TIMEOUT_MS;
      } else {
        process.env.YUNA_EVAL_IDLE_TIMEOUT_MS = previous;
      }
    }
  });
});

describe('createEvalIdleWatchdog', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('空闲到点只触发一次回调', () => {
    jest.useFakeTimers();
    const onIdle = jest.fn();
    const watchdog = createEvalIdleWatchdog({ idleTimeoutMs: 100, onIdle });

    watchdog.touch();
    jest.advanceTimersByTime(99);
    expect(onIdle).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
    expect(watchdog.hasFired()).toBe(true);

    jest.advanceTimersByTime(1000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it('心跳重置计时，停止后清理', () => {
    jest.useFakeTimers();
    const onIdle = jest.fn();
    const watchdog = createEvalIdleWatchdog({ idleTimeoutMs: 100, onIdle });

    watchdog.touch();
    jest.advanceTimersByTime(80);
    watchdog.touch();
    jest.advanceTimersByTime(80);
    expect(onIdle).not.toHaveBeenCalled();

    watchdog.stop();
    jest.advanceTimersByTime(1000);
    expect(onIdle).not.toHaveBeenCalled();
    expect(watchdog.hasFired()).toBe(false);
  });

  it('阈值不大于零时禁用', () => {
    jest.useFakeTimers();
    const onIdle = jest.fn();
    const watchdog = createEvalIdleWatchdog({ idleTimeoutMs: 0, onIdle });

    watchdog.touch();
    jest.advanceTimersByTime(100_000);
    expect(onIdle).not.toHaveBeenCalled();
  });
});

describe('runCellWithIdleWatchdog', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('空闲超时中止执行并返回结构化超时结果', async () => {
    jest.useFakeTimers();
    // 是否收到中止信号
    let aborted = false;
    const running = runCellWithIdleWatchdog({
      cellId: 'idle-cell',
      startedAt: Date.now(),
      idleTimeoutMs: 100,
      execute: (context) =>
        new Promise<EvalCellResult>((resolve) => {
          context.signal?.addEventListener(
            'abort',
            () => {
              aborted = true;
              resolve(cancelledResult('idle-cell'));
            },
            { once: true },
          );
        }),
    });

    await jest.advanceTimersByTimeAsync(100);
    const result = await running;

    expect(aborted).toBe(true);
    expect(result.status).toBe('timeout');
    expect(result.stopReason).toBe('idle-timeout');
    expect(result.error?.name).toBe('EvalIdleTimeoutError');
  });

  it('持续心跳时不触发超时', async () => {
    jest.useFakeTimers();
    // 执行中上报心跳的函数
    let heartbeat: (() => void) | null = null;
    // 结束执行的函数
    let finish: ((result: EvalCellResult) => void) | null = null;
    const running = runCellWithIdleWatchdog({
      cellId: 'heartbeat-cell',
      startedAt: Date.now(),
      idleTimeoutMs: 100,
      execute: (context) => {
        heartbeat = context.heartbeat;
        return new Promise<EvalCellResult>((resolve) => {
          finish = resolve;
        });
      },
    });

    await jest.advanceTimersByTimeAsync(80);
    (heartbeat as (() => void) | null)?.();
    await jest.advanceTimersByTimeAsync(80);
    (heartbeat as (() => void) | null)?.();
    await jest.advanceTimersByTimeAsync(80);

    (finish as ((result: EvalCellResult) => void) | null)?.(okResult('heartbeat-cell'));
    await expect(running).resolves.toMatchObject({ status: 'ok' });
  });

  it('外部取消不误报空闲超时', async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    const running = runCellWithIdleWatchdog({
      cellId: 'cancel-cell',
      startedAt: Date.now(),
      idleTimeoutMs: 100,
      signal: controller.signal,
      execute: (context) =>
        new Promise<EvalCellResult>((resolve) => {
          context.signal?.addEventListener(
            'abort',
            () => resolve(cancelledResult('cancel-cell')),
            { once: true },
          );
        }),
    });

    controller.abort();
    await expect(running).resolves.toMatchObject({
      status: 'cancelled',
      stopReason: 'cancelled',
    });
  });

  it('正常完成不回归且清理计时', async () => {
    jest.useFakeTimers();
    const result = await runCellWithIdleWatchdog({
      cellId: 'ok-cell',
      startedAt: Date.now(),
      idleTimeoutMs: 100,
      execute: () => Promise.resolve(okResult('ok-cell')),
    });

    expect(result.status).toBe('ok');
    await jest.advanceTimersByTimeAsync(1000);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('阈值关闭时直接执行', async () => {
    const result = await runCellWithIdleWatchdog({
      cellId: 'disabled-cell',
      startedAt: Date.now(),
      idleTimeoutMs: 0,
      execute: () => Promise.resolve(okResult('disabled-cell')),
    });

    expect(result.status).toBe('ok');
  });
});

describe('buildIdleTimeoutResult', () => {
  it('返回非成功的结构化超时结果', () => {
    const result = buildIdleTimeoutResult('cell-x', Date.now() - 5, 1000);

    expect(result.status).toBe('timeout');
    expect(result.stopReason).toBe('idle-timeout');
    expect(result.error).toMatchObject({ name: 'EvalIdleTimeoutError' });
    expect(result.error?.text).toContain('1000');
  });
});

