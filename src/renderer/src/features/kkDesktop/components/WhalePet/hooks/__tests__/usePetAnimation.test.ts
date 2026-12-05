import { act, renderHook } from '@testing-library/react';

jest.mock('../../consts/animations', () => ({
  ANIMATION_GROUPS: {
    idleBase: 'idle-base',
    idlePool: ['idle-a'],
    workPool: ['work-a'],
    workBreakPool: ['break-a'],
    workEnd: 'work-end',
    workDisturbed: 'work-disturbed',
  },
}));

import { usePetAnimation } from '../usePetAnimation';
import type { PetPackView } from '../packRegistry';

describe('usePetAnimation 工作模式', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('工作开始后待机定时器不再覆盖工作动画', () => {
    const { result } = renderHook(() => usePetAnimation());
    const play = jest.fn();
    result.current.stageRef.current = {
      play,
      stop: jest.fn(),
      getAnim: jest.fn(() => ''),
      hasPending: jest.fn(() => false),
      getFacing: jest.fn(() => 'right'),
      getPlayback: jest.fn(() => null),
    };

    act(() => {
      result.current.playIdleCycle();
    });
    // info 手动结束首个待机动画，触发下一次待机定时器
    act(() => {
      play.mock.calls[0][1].onEnded();
    });
    play.mockClear();

    act(() => {
      result.current.isWorkingRef.current = true;
      result.current.startWorkLoop();
    });
    const workPlayCount = play.mock.calls.length;
    expect(workPlayCount).toBeGreaterThan(0);

    // info 待机间隔上限 2.4s；若未清理，会被下一次待机覆盖
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(play).toHaveBeenCalledTimes(workPlayCount);
  });

  it('工作中直接请求待机不会播放待机动画', () => {
    const { result } = renderHook(() => usePetAnimation());
    const play = jest.fn();
    result.current.stageRef.current = {
      play,
      stop: jest.fn(),
      getAnim: jest.fn(() => ''),
      hasPending: jest.fn(() => false),
      getFacing: jest.fn(() => 'right'),
      getPlayback: jest.fn(() => null),
    };

    act(() => {
      result.current.isWorkingRef.current = true;
      result.current.playIdleCycle();
    });

    expect(play).not.toHaveBeenCalled();
  });

  it('工作中普通插播动画被忽略', () => {
    const { result } = renderHook(() => usePetAnimation());
    const play = jest.fn();
    result.current.stageRef.current = {
      play,
      stop: jest.fn(),
      getAnim: jest.fn(() => ''),
      hasPending: jest.fn(() => false),
      getFacing: jest.fn(() => 'right'),
      getPlayback: jest.fn(() => null),
    };

    act(() => {
      result.current.isWorkingRef.current = true;
      result.current.playSpecial('待机呼吸休闲', '普通气泡');
    });

    expect(play).not.toHaveBeenCalled();
    expect(result.current.bubbleMessage).toBe('');
  });

  it('多帧重渲后待机定时器仍存活（物理驱动逐帧重渲不清轮播定时器）', () => {
    const { result, rerender } = renderHook(() => usePetAnimation());
    const play = jest.fn();
    result.current.stageRef.current = {
      play,
      stop: jest.fn(),
      getAnim: jest.fn(() => ''),
      hasPending: jest.fn(() => false),
      getFacing: jest.fn(() => 'right'),
      getPlayback: jest.fn(() => null),
    };

    // 播放首个待机动画并手动结束（触发 600-2400ms 轮播定时器）
    act(() => {
      result.current.playIdleCycle();
    });
    act(() => {
      play.mock.calls[0][1].onEnded();
    });
    expect(play).toHaveBeenCalledTimes(1);

    // info 模拟物理驱动器逐帧 setState 引发的连续重渲（旧缺陷下每帧重跑卸载 effect 清掉轮播定时器）
    rerender();
    rerender();
    rerender();

    // 待机间隔上限 2.4s；若定时器被重渲清除则不会续播第二段
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(play).toHaveBeenCalledTimes(2);
  });

  it('packs 快照晚到时按新包待机池重播，不停留在内置皮肤', () => {
    /** 包快照 */
    const pack: PetPackView = {
      root: 'gemini',
      animUrlBase: '/pet-asset/gemini',
      config: {
        idle: ['包待机'],
        turn: [],
        drag: [],
        clicks: [],
        moves: { default: { minDist: 60, maxDist: 240, margin: 20, leadSec: 2, tailSec: 2 }, actions: [] },
        categories: [],
        events: { balance: [], whisper: [], workStatus: [] },
      },
    };
    const { result, rerender } = renderHook<
      ReturnType<typeof usePetAnimation>,
      { packs: PetPackView[] }
    >(({ packs }) => usePetAnimation(packs), { initialProps: { packs: [] } });
    const play = jest.fn();
    result.current.stageRef.current = {
      play,
      stop: jest.fn(),
      getAnim: jest.fn(() => ''),
      hasPending: jest.fn(() => false),
      getFacing: jest.fn(() => 'right'),
      getPlayback: jest.fn(() => null),
    };
    act(() => {
      result.current.playIdleCycle();
    });
    play.mockClear();

    act(() => {
      result.current.syncPrimaryPackRoot('gemini');
      rerender({ packs: [pack] });
    });

    expect(play).toHaveBeenCalled();
    expect(play).toHaveBeenLastCalledWith('包待机', expect.anything());
  });
});
