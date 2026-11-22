/**
 * 播放队列预合成调度测试：播放当前段时预取下一段、去重、异常静默。
 *
 * @jest-environment node
 */

import { StreamingPlaybackQueue, type PlaybackSink } from '../streamingPlaybackQueue';

/** 可控播放宿主 */
function createControlledSink() {
  const calls: string[] = [];
  const resolvers: Array<() => void> = [];
  const speak = jest.fn((text: string) => {
    calls.push(text);
    return new Promise<void>((resolve) => {
      resolvers.push(resolve);
    });
  });
  const stop = jest.fn(() => {
    const pending = resolvers.splice(0);
    for (const resolve of pending) {
      resolve();
    }
  });
  return {
    sink: { speak, stop } as PlaybackSink,
    calls,
    speak,
    stop,
    completeNext: () => resolvers.shift()?.(),
  };
}

/** 等待微任务清空 */
const flushMicrotasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('StreamingPlaybackQueue 预合成调度', () => {
  it('入队后即预取队首片段', async () => {
    const { sink } = createControlledSink();
    const prepare = jest.fn().mockResolvedValue(undefined);
    const queue = new StreamingPlaybackQueue({ sink, prepare });
    queue.begin();
    queue.enqueue(['第一段足够长的测试文本内容。']);
    await flushMicrotasks();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare.mock.calls[0]?.[0]).toBe('第一段足够长的测试文本内容。');
  });

  it('播放当前段时预取下一段（首段提前预取缩短首声等待）', async () => {
    const { sink, completeNext } = createControlledSink();
    const prepare = jest.fn().mockResolvedValue(undefined);
    const queue = new StreamingPlaybackQueue({ sink, prepare });
    queue.begin();
    queue.enqueue(['第一段足够长的测试文本内容。', '第二段足够长的测试文本内容。']);
    await flushMicrotasks();
    // info 空闲入队先预取队首（首声更快），进入播放位后再预取下一段
    const preparedTexts = prepare.mock.calls.map((call) => call[0]);
    expect(preparedTexts).toEqual([
      '第一段足够长的测试文本内容。',
      '第二段足够长的测试文本内容。',
    ]);
    completeNext();
    queue.clear();
  });

  it('播放过程中到达的下一段也立即预取（流式文本关键场景）', async () => {
    const { sink, completeNext } = createControlledSink();
    const prepare = jest.fn().mockResolvedValue(undefined);
    const queue = new StreamingPlaybackQueue({ sink, prepare });
    queue.begin();
    queue.enqueue(['第一段足够长的测试文本内容。']);
    await flushMicrotasks();
    expect(prepare.mock.calls.map((call) => call[0])).toEqual([
      '第一段足够长的测试文本内容。',
    ]);
    // info 首段播放中文本继续流入，下一段到达时应立刻预取，播放结束时音频已就绪
    queue.enqueue(['第二段足够长的测试文本内容。']);
    await flushMicrotasks();
    expect(prepare.mock.calls.map((call) => call[0])).toEqual([
      '第一段足够长的测试文本内容。',
      '第二段足够长的测试文本内容。',
    ]);
    completeNext();
    queue.clear();
  });

  it('同一文本不重复预取', async () => {
    const { sink } = createControlledSink();
    const prepare = jest.fn().mockResolvedValue(undefined);
    const queue = new StreamingPlaybackQueue({ sink, prepare });
    queue.begin();
    queue.enqueue(['重复文本足够长的测试内容。']);
    // info 首次预取未完成前再次入队同文本，不应重复发起预取
    queue.enqueue(['重复文本足够长的测试内容。']);
    await flushMicrotasks();
    expect(prepare).toHaveBeenCalledTimes(1);
    queue.clear();
  });

  it('预取失败静默且不阻断播放', async () => {
    const { sink, speak } = createControlledSink();
    const prepare = jest.fn().mockRejectedValue(new Error('edge down'));
    const queue = new StreamingPlaybackQueue({ sink, prepare });
    queue.begin();
    queue.enqueue(['预取失败仍应正常播放的测试文本。']);
    await flushMicrotasks();
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('未提供 prepare 时不产生预取调用', async () => {
    const { sink, speak } = createControlledSink();
    const queue = new StreamingPlaybackQueue({ sink });
    queue.begin();
    queue.enqueue(['无预取能力的测试文本内容。']);
    await flushMicrotasks();
    expect(speak).toHaveBeenCalledTimes(1);
  });
});
