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
      getFacing: jest.fn(() => 'right'),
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
      getFacing: jest.fn(() => 'right'),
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
      getFacing: jest.fn(() => 'right'),
    };

    act(() => {
      result.current.isWorkingRef.current = true;
      result.current.playSpecial('待机呼吸休闲', '普通气泡');
    });

    expect(play).not.toHaveBeenCalled();
    expect(result.current.bubbleMessage).toBe('');
  });
});
