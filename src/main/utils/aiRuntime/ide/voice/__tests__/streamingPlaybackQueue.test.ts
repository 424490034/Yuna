/**
 * 流式播放队列测试：全量保留不丢句、失败回退、停止清空与宿主异常兜底
 *
 * @jest-environment node
 */

import { StreamingPlaybackQueue, type PlaybackSink } from '../streamingPlaybackQueue';

/** 自动结算宿主 */
function createAutoSink() {
  /** 播放文本顺序 */
  const calls: string[] = [];
  const speak = jest.fn(async (text: string) => {
    calls.push(text);
  });
  const stop = jest.fn();
  const sink: PlaybackSink = { speak, stop };
  return { sink, calls, speak, stop };
}

/** 可控播放宿主 */
function createControlledSink() {
  /** 播放文本顺序 */
  const calls: string[] = [];
  /** 待结算 */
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
  return { sink: { speak, stop }, calls, speak, stop, completeNext: () => resolvers.shift()?.() };
}

describe('StreamingPlaybackQueue', () => {
  it('待播片段堆积时全量保留并按序播放，不丢弃任何片段', async () => {
    const { sink, calls } = createAutoSink();
    const queue = new StreamingPlaybackQueue({ sink });
    queue.begin();
    const texts = ['第一段', '第二段', '第三段', '第四段', '第五段'];
    queue.enqueue(texts);
    // info 首段已进入播放位，其余仍在缓冲
    expect(queue.pendingCount).toBe(texts.length - 1);
    await queue.seal();
    expect(calls).toEqual(texts);
  });

  it('长回复场景前段不被丢弃（朗读完整）', async () => {
    const { sink, calls } = createAutoSink();
    const queue = new StreamingPlaybackQueue({ sink });
    queue.begin();
    // info 模拟生成侧快速流入 30 句、播放侧逐句慢速消费
    const texts = Array.from({ length: 30 }, (_, index) => `这是第 ${index + 1} 句话的内容，用于验证不丢句。`);
    for (const text of texts) {
      queue.enqueue([text]);
    }
    await queue.seal();
    expect(calls).toEqual(texts);
  });

  it('单段失败回退非流式路径并继续后续片段', async () => {
    const { sink, speak } = createAutoSink();
    speak.mockRejectedValueOnce(new Error('boom')).mockResolvedValue(undefined);
    const fallback = jest.fn().mockResolvedValue(undefined);
    const queue = new StreamingPlaybackQueue({ sink, fallback });
    queue.begin();
    queue.enqueue(['失败段', '后续段']);
    await queue.seal();
    expect(fallback).toHaveBeenCalledWith('失败段');
    expect(queue.failedSegments).toBe(1);
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('停止即清空待播片段、停止宿主并结算 idle', async () => {
    const { sink, stop, speak } = createControlledSink();
    const queue = new StreamingPlaybackQueue({ sink });
    queue.begin();
    queue.enqueue(['第一段', '第二段', '第三段']);
    expect(queue.pendingCount).toBe(2);
    queue.clear();
    expect(stop).toHaveBeenCalled();
    expect(queue.pendingCount).toBe(0);
    await expect(queue.idle()).resolves.toBeUndefined();
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('宿主停止抛错时仍完成清理', async () => {
    const speak = jest.fn(async () => undefined);
    const stop = jest.fn(() => {
      throw new Error('stop failed');
    });
    const queue = new StreamingPlaybackQueue({ sink: { speak, stop } });
    expect(() => queue.begin()).not.toThrow();
    queue.enqueue(['第一段']);
    expect(() => queue.clear()).not.toThrow();
    expect(queue.pendingCount).toBe(0);
    expect(queue.isSpeaking()).toBe(false);
  });

  it('让位只降低增益，当前段不重播，恢复后还原增益', async () => {
    const { sink, calls } = createControlledSink();
    const setGain = jest.fn();
    const queue = new StreamingPlaybackQueue({ sink: { ...sink, setGain } });
    queue.begin();
    queue.enqueue(['第一段', '第二段']);
    expect(calls).toEqual(['第一段']);
    expect(queue.pendingCount).toBe(1);

    queue.duck(0.2);
    expect(setGain).toHaveBeenLastCalledWith(0.2);
    expect(calls).toEqual(['第一段']);
    expect(queue.pendingCount).toBe(1);

    queue.unduck();
    expect(setGain).toHaveBeenLastCalledWith(1);
    expect(calls).toEqual(['第一段']);
    queue.clear();
  });
});
