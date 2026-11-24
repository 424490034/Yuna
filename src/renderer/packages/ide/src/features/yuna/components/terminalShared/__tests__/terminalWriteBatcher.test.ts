/**
 * 终端输出合批器测试：同帧合并、跨帧顺序、容量阈值、销毁清理。
 */
import {
  createTerminalWriteBatcher,
  DEFAULT_TERMINAL_WRITE_BATCH_LIMIT,
} from '../terminalWriteBatcher';

/** 创建可控调度器：手动触发帧回调，便于断言合批时机 */
function createHarness(overrides?: { maxPendingChars?: number; writeError?: boolean }) {
  const writes: string[] = [];
  let scheduled: (() => void) | null = null;
  const write = jest.fn((data: string) => {
    if (overrides?.writeError) {
      throw new Error('write-failed');
    }
    writes.push(data);
  });
  const batcher = createTerminalWriteBatcher({
    write,
    schedule: (callback) => {
      scheduled = callback;
      return 1;
    },
    cancel: () => {
      scheduled = null;
    },
    ...(overrides?.maxPendingChars ? { maxPendingChars: overrides.maxPendingChars } : {}),
  });
  return {
    writes,
    write,
    mount: () => scheduled,
    fireFrame: () => {
      const callback = scheduled;
      scheduled = null;
      callback?.();
    },
    batcher,
  };
}

describe('createTerminalWriteBatcher', () => {
  it('同一帧内多次入队合并为一次写入', () => {
    const harness = createHarness();
    harness.batcher.enqueue('a');
    harness.batcher.enqueue('bc');
    harness.batcher.enqueue('');

    expect(harness.write).not.toHaveBeenCalled();
    harness.fireFrame();

    expect(harness.writes).toEqual(['abc']);
  });

  it('跨帧写入保持入队顺序与滚动缓冲连续', () => {
    const harness = createHarness();
    harness.batcher.enqueue('one');
    harness.batcher.enqueue('\r\n');
    harness.fireFrame();
    harness.batcher.enqueue('two');
    harness.fireFrame();

    expect(harness.writes).toEqual(['one\r\n', 'two']);
  });

  it('达到容量阈值时同步冲刷且不丢数据', () => {
    const harness = createHarness({ maxPendingChars: 4 });
    harness.batcher.enqueue('ab');
    harness.batcher.enqueue('cd');

    expect(harness.writes).toEqual(['abcd']);
    expect(harness.batcher.pendingLength()).toBe(0);
  });

  it('默认容量阈值为 1MB', () => {
    expect(DEFAULT_TERMINAL_WRITE_BATCH_LIMIT).toBe(1024 * 1024);
  });

  it('销毁后取消调度并忽略后续入队', () => {
    const harness = createHarness();
    harness.batcher.enqueue('pending');
    expect(harness.batcher.pendingLength()).toBe(7);
    harness.batcher.dispose();

    expect(harness.mount()).toBeNull();
    harness.batcher.enqueue('late');
    harness.fireFrame();

    expect(harness.write).not.toHaveBeenCalled();
    expect(harness.batcher.pendingLength()).toBe(0);
  });

  it('写出异常不阻断后续输出', () => {
    const harness = createHarness({ writeError: true });
    harness.batcher.enqueue('x');
    expect(() => harness.fireFrame()).not.toThrow();
    expect(harness.write).toHaveBeenCalledTimes(1);
  });

  it('flush 立即写出挂起内容', () => {
    const harness = createHarness();
    harness.batcher.enqueue('a');
    harness.batcher.flush();

    expect(harness.writes).toEqual(['a']);
    expect(harness.batcher.pendingLength()).toBe(0);
  });
});
