/**
 * @jest-environment node
 */
// info streamIdleIteratorCore / streamTerminalGraceCore 单元测试：双看门狗、语义进度、本地工作滑移、终态宽限
import {
  StreamStallError,
  iterateWithIdleTimeout,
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
    const generator = iterateWithIdleTimeout(silent<number>(), { idleTimeoutMs: 30, errorMessage: 'idle' });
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
