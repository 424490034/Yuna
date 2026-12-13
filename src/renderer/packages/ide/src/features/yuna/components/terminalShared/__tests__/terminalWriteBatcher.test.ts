/**
 * 终端输出合批器测试：同帧合并、跨帧顺序、容量阈值、销毁清理、
 * 流控（VS Code FlowControlConstants 语义：高水位暂停 / 低水位恢复 / ack 聚合 / 强制恢复）。
 */
import {
  createTerminalWriteBatcher,
  DEFAULT_TERMINAL_WRITE_BATCH_LIMIT,
  TERMINAL_CHAR_COUNT_ACK_SIZE,
  TERMINAL_HIGH_WATERMARK_CHARS,
  TERMINAL_LOW_WATERMARK_CHARS,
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

/** 创建流控 harness：write 支持手动触发"解析完成回调"驱动 ack */
function createFlowControlHarness(options?: { onAck?: (charCount: number) => void }) {
  let scheduled: (() => void) | null = null;
  const callbacks: Array<(() => void) | undefined> = [];
  const write = jest.fn((data: string, callback?: () => void) => {
    callbacks.push(callback);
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
    flowControl: true,
    onAck: options?.onAck,
  });
  return {
    write,
    fireFrame: () => {
      const callback = scheduled;
      scheduled = null;
      callback?.();
    },
    /** 触发最近一次 write 的"解析完成回调"（xterm.write(data, callback) 语义） */
    resolveLastWrite: () => {
      const callback = callbacks.pop();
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

  describe('流控（VS Code FlowControlConstants 语义）', () => {
    it('默认常量 1:1 对齐上游 FlowControlConstants', () => {
      expect(TERMINAL_HIGH_WATERMARK_CHARS).toBe(100000);
      expect(TERMINAL_LOW_WATERMARK_CHARS).toBe(5000);
      expect(TERMINAL_CHAR_COUNT_ACK_SIZE).toBe(5000);
    });

    it('未启用流控时 write 不携带解析回调且 acknowledgeDataEvent 无操作', () => {
      const harness = createHarness();
      harness.batcher.enqueue('data');
      harness.fireFrame();

      expect(harness.write).toHaveBeenCalledWith('data');
      expect(harness.batcher.isPaused()).toBe(false);
    });

    it('超过高水位暂停下发，ack 回落低水位以下恢复并冲刷缓冲', () => {
      const harness = createFlowControlHarness();
      // 首帧正常下发
      harness.batcher.enqueue('first');
      harness.fireFrame();
      expect(harness.write).toHaveBeenCalledTimes(1);
      harness.resolveLastWrite();

      // 超过高水位：暂停（数据只入队不调度）
      const chunk = 'x'.repeat(TERMINAL_HIGH_WATERMARK_CHARS + 1);
      harness.batcher.enqueue(chunk);
      expect(harness.batcher.isPaused()).toBe(true);
      harness.batcher.enqueue('while-paused');
      harness.fireFrame();
      expect(harness.write).toHaveBeenCalledTimes(1);

      // 首帧 ack 完成（回收 first.length），仍高于低水位 → 保持暂停
      expect(harness.batcher.isPaused()).toBe(true);

      // 恢复：ack 后回落到低水位以下 → 补排一帧冲刷
      harness.batcher.acknowledgeDataEvent(chunk.length + 'while-paused'.length);
      expect(harness.batcher.isPaused()).toBe(false);
      harness.fireFrame();
      expect(harness.write).toHaveBeenCalledTimes(2);
      expect(harness.write).toHaveBeenLastCalledWith(
        `${chunk}while-paused`,
        expect.any(Function),
      );
    });

    it('ack 按 CharCountAckSize 粒度聚合转发', () => {
      const onAck = jest.fn();
      const harness = createFlowControlHarness({ onAck });
      harness.batcher.enqueue('a'.repeat(TERMINAL_CHAR_COUNT_ACK_SIZE * 2 + 1));
      harness.fireFrame();
      harness.resolveLastWrite();

      // 5000 粒度：2 次 ack（5000 + 5000），余 1 字符不满一粒度不转发
      expect(onAck).toHaveBeenCalledTimes(2);
      expect(onAck).toHaveBeenNthCalledWith(1, TERMINAL_CHAR_COUNT_ACK_SIZE);
      expect(onAck).toHaveBeenNthCalledWith(2, TERMINAL_CHAR_COUNT_ACK_SIZE);
    });

    it('clearUnacknowledgedChars 清零强制恢复', () => {
      const harness = createFlowControlHarness();
      harness.batcher.enqueue('x'.repeat(TERMINAL_HIGH_WATERMARK_CHARS + 1));
      expect(harness.batcher.isPaused()).toBe(true);
      harness.batcher.clearUnacknowledgedChars();

      expect(harness.batcher.isPaused()).toBe(false);
      harness.fireFrame();
      expect(harness.write).toHaveBeenCalledTimes(1);
    });

    it('flush 手动冲刷绕过暂停', () => {
      const harness = createFlowControlHarness();
      harness.batcher.enqueue('x'.repeat(TERMINAL_HIGH_WATERMARK_CHARS + 1));
      expect(harness.batcher.isPaused()).toBe(true);
      harness.batcher.flush();

      expect(harness.write).toHaveBeenCalledTimes(1);
      expect(harness.write).toHaveBeenCalledWith(expect.any(String), expect.any(Function));
      expect(harness.batcher.pendingLength()).toBe(0);
    });

    it('write 未携带解析回调时流控不致死锁（ack 通道仅计数缓冲）', () => {
      const harness = createFlowControlHarness();
      harness.batcher.enqueue('small');
      harness.fireFrame();

      // write 已被调用但回调未触发：未确认计数不回落；clearUnacknowledgedChars 可强制恢复
      expect(harness.batcher.isPaused()).toBe(false);
      harness.batcher.clearUnacknowledgedChars();
      expect(harness.batcher.isPaused()).toBe(false);
    });
  });
});
