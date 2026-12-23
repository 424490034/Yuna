/**
 * useDiscussionRecorder 测试：播放感知回声门控对打断能量上行的抑制与放行。
 * 采音以替身注入，VAD 使用真实实现，帧数据直接驱动 onFrame。
 */
import { act, renderHook } from '@testing-library/react';

import { useDiscussionRecorder } from '../../../../../../../agent-chat/src/voice-discussion/hooks/useDiscussionRecorder';

/** 采音帧回调（start 时由替身捕获） */
let captureOnFrame: ((pcm: Float32Array) => void) | null = null;

jest.mock('../../../../../../../agent-chat/src/voice-discussion/utils/audioResampler', () => ({
  DISCUSSION_SAMPLE_RATE: 16000,
  createDiscussionCapture: () => ({
    sampleRate: 16000,
    start: async (options: { onFrame: (pcm: Float32Array) => void }) => {
      captureOnFrame = options.onFrame;
    },
    stop: async () => undefined,
  }),
}));

/** 构造定值帧 */
function constantFrame(value: number): Float32Array {
  return new Float32Array(1024).fill(value);
}

describe('useDiscussionRecorder 回声门控', () => {
  /** 打断能量回调 */
  const onLevel = jest.fn();
  /** 分句回调 */
  const onSegment = jest.fn();
  /** 播放出声状态 */
  const getPlaybackAudible = jest.fn(() => true);

  beforeEach(() => {
    captureOnFrame = null;
    onLevel.mockReset();
    onSegment.mockReset();
    getPlaybackAudible.mockReturnValue(true);
  });

  it('回声占主导：不上行打断能量', async () => {
    const ref = constantFrame(0.2);
    const { result } = renderHook(() =>
      useDiscussionRecorder({
        onSegment,
        onLevel,
        getRefFrame: () => ref,
        getPlaybackAudible,
        getPlaybackActive: getPlaybackAudible,
      }),
    );
    await act(async () => {
      await result.current.start();
    });
    act(() => {
      result.current.setInterruptMode(true);
    });
    // info 麦克风能量为参考的 0.6 倍且完全相关：判定为回声
    act(() => {
      captureOnFrame?.(constantFrame(0.12));
    });
    expect(onLevel).not.toHaveBeenCalled();
  });

  it('用户明显高于回声：上行打断能量', async () => {
    const ref = constantFrame(0.2);
    const { result } = renderHook(() =>
      useDiscussionRecorder({
        onSegment,
        onLevel,
        getRefFrame: () => ref,
        getPlaybackAudible,
        getPlaybackActive: getPlaybackAudible,
      }),
    );
    await act(async () => {
      await result.current.start();
    });
    act(() => {
      result.current.setInterruptMode(true);
    });
    // info 麦克风能量为参考的 3 倍：判定为双讲
    act(() => {
      captureOnFrame?.(constantFrame(0.6));
    });
    expect(onLevel).toHaveBeenCalled();
  });

  it('非播报阶段：不做门控，正常上行能量', async () => {
    const { result } = renderHook(() =>
      useDiscussionRecorder({
        onSegment,
        onLevel,
        getRefFrame: () => constantFrame(0.2),
        getPlaybackAudible,
        getPlaybackActive: getPlaybackAudible,
      }),
    );
    await act(async () => {
      await result.current.start();
    });
    getPlaybackAudible.mockReturnValue(false);
    act(() => {
      captureOnFrame?.(constantFrame(0.12));
    });
    expect(onLevel).toHaveBeenCalled();
  });
});
