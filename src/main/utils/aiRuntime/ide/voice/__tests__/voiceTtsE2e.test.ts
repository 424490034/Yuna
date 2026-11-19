/**
 * TTS 端到端验收：首包即播、新流抢占、失败回退与中止清空
 *
 * @jest-environment node
 */

const speakMock = jest.fn();
const stopMock = jest.fn();

jest.mock('../systemTtsHost', () => ({
  systemTtsHost: {
    speak: (...args: unknown[]) => speakMock(...args),
    stop: () => stopMock(),
  },
}));

jest.mock('../voiceSettingsCore', () => ({
  resolveStreamReadAloudEnabled: () => true,
}));

import {
  beginStreamingReadAloud,
  cancelStreamingReadAloud,
  feedStreamingReadAloud,
  finishStreamingReadAloud,
} from '../streamingReadAloudBridge';
import { streamingVocalizer } from '../streamingVocalizer';

/** 足够长的三句文本 */
const FIRST = '这是第一句话用来验证流式首包是否立即开始朗读。';
const SECOND = '这是第二句话用来验证新流抢占旧流后的播放内容。';

describe('TTS 端到端验收', () => {
  /** 手动结算的播放等待 */
  let resolvers: Array<() => void> = [];

  beforeEach(() => {
    resolvers = [];
    speakMock.mockReset();
    stopMock.mockReset();
    speakMock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    stopMock.mockImplementation(() => {
      const pending = resolvers.splice(0);
      for (const resolve of pending) {
        resolve();
      }
    });
  });

  afterEach(() => {
    cancelStreamingReadAloud();
    streamingVocalizer.clear();
  });

  it('首段就绪即播放，不等整轮回复结束', () => {
    beginStreamingReadAloud('thread-1');
    feedStreamingReadAloud('thread-1', FIRST);
    expect(speakMock).toHaveBeenCalledTimes(1);
    expect(speakMock.mock.calls[0]?.[0]).toBe(FIRST);
  });

  it('新一轮朗读抢占旧流并停止旧播放', () => {
    beginStreamingReadAloud('thread-1');
    feedStreamingReadAloud('thread-1', FIRST);
    beginStreamingReadAloud('thread-1');
    feedStreamingReadAloud('thread-1', SECOND);
    expect(stopMock).toHaveBeenCalled();
    expect(speakMock).toHaveBeenCalledTimes(2);
    expect(speakMock.mock.calls[1]?.[0]).toBe(SECOND);
  });

  it('单段播放失败回退非流式路径且不中断轮次', async () => {
    speakMock.mockRejectedValueOnce(new Error('engine down')).mockResolvedValue(undefined);
    beginStreamingReadAloud('thread-1');
    feedStreamingReadAloud('thread-1', FIRST);
    finishStreamingReadAloud('thread-1', false);
    await streamingVocalizer.idle();
    expect(speakMock).toHaveBeenCalledTimes(2);
    expect(speakMock.mock.calls[1]?.[0]).toBe(FIRST);
    expect(streamingVocalizer.failedSegments).toBeGreaterThanOrEqual(1);
  });

  it('中止轮次立即停止并清空待播片段', () => {
    beginStreamingReadAloud('thread-1');
    feedStreamingReadAloud('thread-1', FIRST);
    feedStreamingReadAloud('thread-1', SECOND);
    finishStreamingReadAloud('thread-1', true);
    expect(stopMock).toHaveBeenCalled();
    expect(streamingVocalizer.pendingCount).toBe(0);
    expect(streamingVocalizer.isSpeaking()).toBe(false);
  });
});
