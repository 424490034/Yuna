/**
 * @jest-environment node
 */
// info streamIdleIteratorCore / streamTerminalGraceCore 单元测试：双看门狗、语义进度、本地工作滑移、终态宽限
import {
  StreamStallError,
  iterateWithIdleTimeout,
  resolveFirstEventTimeoutMs,
  type LocalWorkSource,
} from '../streamIdleIteratorCore';
import { iterateWithTerminalGrace } from '../streamTerminalGraceCore';

// info 可中止 sleep
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// info 排空异步生成器（抛错向上传播）
async function drain<TItem>(generator: AsyncGenerator<TItem>): Promise<TItem[]> {
  const items: TItem[] = [];
  for await (const item of generator) items.push(item);
  return items;
}

// info 永不产出、永不结束的静默源
async function* silent<TItem>(): AsyncGenerator<TItem> {
  // info 空产出后永久挂起，模拟零字节黑洞
  yield* [] as TItem[];
  await new Promise<void>(() => {});
}

describe('iterateWithIdleTimeout', () => {
  it('空闲超时抛出 StreamStallError', async () => {
    const generator = iterateWithIdleTimeout(silent<number>(), {
      idleTimeoutMs: 30,
      errorMessage: 'idle',
      // info 显式首事件预算避免空流被缺省 300s 下限接管（缺省语义由专项用例覆盖）
      firstItemTimeoutMs: 30,
    });
    await expect(drain(generator)).rejects.toThrow(StreamStallError);
  });

  it('首事件超时优先于空闲超时', async () => {
    const onFirstItemTimeout = jest.fn();
    const generator = iterateWithIdleTimeout(silent<number>(), {
      idleTimeoutMs: 1000,
      firstItemTimeoutMs: 20,
      errorMessage: 'idle',
      firstItemErrorMessage: 'first',
      onFirstItemTimeout,
    });
    await expect(drain(generator)).rejects.toThrow('first');
    expect(onFirstItemTimeout).toHaveBeenCalled();
  });

  it('非进度项不重置空闲截止（keepalive 无法续命）', async () => {
    async function* keepalive(): AsyncGenerator<{ progress: boolean }> {
      for (;;) {
        await delay(5);
        yield { progress: false };
      }
    }
    const generator = iterateWithIdleTimeout(keepalive(), {
      idleTimeoutMs: 40,
      errorMessage: 'idle',
      // info keepalive 持续产出但不算进度：首事件预算显式收紧到 40ms 加速判决
      firstItemTimeoutMs: 40,
      isProgressItem: (item) => item.progress,
    });
    await expect(drain(generator)).rejects.toThrow(StreamStallError);
  });

  it('进度项重置空闲截止（正常运行不中止）', async () => {
    async function* ticks(): AsyncGenerator<{ progress: boolean }> {
      for (let i = 0; i < 5; i++) {
        await delay(5);
        yield { progress: true };
      }
    }
    const generator = iterateWithIdleTimeout(ticks(), {
      idleTimeoutMs: 60,
      errorMessage: 'idle',
      isProgressItem: (item) => item.progress,
    });
    expect(await drain(generator)).toHaveLength(5);
  });

  it('本地工作未结算时截止向后滑移，结算后才中止', async () => {
    const localWork: LocalWorkSource = { hasPendingLocalWork: true, localWorkSettledAt: 0 };
    const generator = iterateWithIdleTimeout(silent<number>(), {
      idleTimeoutMs: 30,
      errorMessage: 'idle',
      // info 显式首事件预算避免空流被缺省 300s 下限接管（滑移语义与缺省无关）
      firstItemTimeoutMs: 30,
      localWork,
    });
    const running = drain(generator);
    setTimeout(() => {
      localWork.hasPendingLocalWork = false;
    }, 90);
    await expect(running).rejects.toThrow(StreamStallError);
  });

  it('中止信号触发即抛错', async () => {
    const controller = new AbortController();
    const generator = iterateWithIdleTimeout(silent<number>(), {
      idleTimeoutMs: 1000,
      errorMessage: 'idle',
      abortSignal: controller.signal,
    });
    const running = drain(generator);
    setTimeout(() => controller.abort(new Error('user abort')), 10);
    await expect(running).rejects.toThrow('user abort');
  });

  it('缺省首事件预算不短于 300s 下限：空流不按 idle 提前判决', async () => {
    // info 空闲 5s、未显式传首事件超时：空流判决应取缺省首事件预算（max(300s, idle)）而非 5s
    jest.useFakeTimers();
    try {
      const generator = iterateWithIdleTimeout(silent<number>(), { idleTimeoutMs: 5000, errorMessage: 'idle' });
      const running = drain(generator);
      let settled = false;
      running.catch(() => {}).finally(() => {
        settled = true;
      });
      // info 空闲预算（5s）已过：空流尚未判决（首事件预算接管）
      await jest.advanceTimersByTimeAsync(6000);
      expect(settled).toBe(false);
      // info 首事件预算（300s 下限）到点：空流判决中止
      await jest.advanceTimersByTimeAsync(300_000);
      await expect(running).rejects.toThrow(StreamStallError);
    } finally {
      jest.useRealTimers();
    }
  });

  it('已产出流切换空闲判决（首事件预算不再作用）', async () => {
    // info 首项产出后进入空闲看门狗（40ms），首事件预算（1000ms）不再兜底
    async function* oneThenSilent(): AsyncGenerator<number> {
      yield 1;
      await new Promise<void>(() => {});
    }
    const generator = iterateWithIdleTimeout(oneThenSilent(), {
      idleTimeoutMs: 40,
      firstItemTimeoutMs: 1000,
      errorMessage: 'idle',
    });
    await expect(drain(generator)).rejects.toThrow('idle');
  });
});

describe('resolveFirstEventTimeoutMs', () => {
  it('缺省取 300s 下限与空闲预算的较大值', () => {
    expect(resolveFirstEventTimeoutMs(undefined, 900_000)).toBe(900_000);
    expect(resolveFirstEventTimeoutMs(undefined, 120_000)).toBe(300_000);
  });

  it('显式值优先（含 0 关闭）；空闲关闭同步关闭', () => {
    expect(resolveFirstEventTimeoutMs(50, 900_000)).toBe(50);
    expect(resolveFirstEventTimeoutMs(0, 900_000)).toBe(0);
    expect(resolveFirstEventTimeoutMs(undefined, 0)).toBe(0);
  });
});

describe('iterateWithTerminalGrace', () => {
  it('终态后源静默超过宽限即干净结束并回调 onGraceEnd', async () => {
    const onGraceEnd = jest.fn();
    const generator = iterateWithTerminalGrace(silent<number>(), {
      finishedAtMs: () => Date.now(),
      graceMs: 20,
      onGraceEnd,
    });
    expect(await drain(generator)).toEqual([]);
    expect(onGraceEnd).toHaveBeenCalled();
  });

  it('未到终态时持续透传源项', async () => {
    async function* source(): AsyncGenerator<number> {
      yield 1;
      yield 2;
    }
    const generator = iterateWithTerminalGrace(source(), { finishedAtMs: () => undefined, graceMs: 1000 });
    expect(await drain(generator)).toEqual([1, 2]);
  });
});

describe('iterateWithIdleTimeout stallSignal', () => {
  it('停滞信号触发 → 抛 StreamStallError 而非调用方中止错误', async () => {
    const controller = new AbortController();
    const generator = iterateWithIdleTimeout(silent<number>(), {
      idleTimeoutMs: 1000,
      errorMessage: 'idle',
      stallSignal: controller.signal,
      stallErrorMessage: 'stalled',
    });
    const running = drain(generator);
    setTimeout(() => controller.abort(), 10);
    await expect(running).rejects.toThrow(StreamStallError);
  });

  it('信号已中止 → 首轮即抛 StreamStallError', async () => {
    const controller = new AbortController();
    controller.abort();
    const generator = iterateWithIdleTimeout(silent<number>(), {
      idleTimeoutMs: 1000,
      errorMessage: 'idle',
      stallSignal: controller.signal,
    });
    await expect(drain(generator)).rejects.toThrow(StreamStallError);
  });

  it('未提供停滞信号时零行为变化', async () => {
    async function* ticks(): AsyncGenerator<number> {
      yield 1;
      yield 2;
    }
    const generator = iterateWithIdleTimeout(ticks(), { idleTimeoutMs: 1000, errorMessage: 'idle' });
    expect(await drain(generator)).toEqual([1, 2]);
  });
});
