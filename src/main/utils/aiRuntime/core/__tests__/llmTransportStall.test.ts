/**
 * @jest-environment node
 */
// info 流式 stall 观测：工具暂停期间不应计入 chunk 间隔
import { createStreamTimeoutManager } from '../llmTransportCore';

/** 测试用超时配置：关闭 idle/hard/first-chunk，保留 stall 统计 */
const config = {
  idleMs: 60_000,
  idleWatchdogEnabled: false,
  hardMs: 0,
  firstChunkWarnMs: 0,
  firstChunkMs: 0,
};

describe('createStreamTimeoutManager stall 统计', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('工具暂停/恢复期间的长间隔不计入 stall', () => {
    const manager = createStreamTimeoutManager(config, jest.fn());
    manager.start();
    jest.advanceTimersByTime(10_000);
    manager.onChunk();

    manager.pause();
    jest.advanceTimersByTime(300_000);
    manager.resume();
    manager.onChunk();

    expect(manager.stop().stallCount).toBe(0);
  });

  it('模型真实 chunk 间隔超过阈值仍计入 stall', () => {
    const manager = createStreamTimeoutManager(config, jest.fn());
    manager.start();
    jest.advanceTimersByTime(10_000);
    manager.onChunk();
    jest.advanceTimersByTime(40_000);
    manager.onChunk();

    expect(manager.stop().stallCount).toBe(1);
  });
});
