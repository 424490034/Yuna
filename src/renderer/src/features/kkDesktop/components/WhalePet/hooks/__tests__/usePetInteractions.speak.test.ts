/** usePetInteractions 交互语音：点击/喂食/唤醒播报气泡原文 + 1.5s 节流 */
import { act, renderHook } from '@testing-library/react';

// info 动画资源表使用 import.meta.glob（Jest 无法解析），此处只校验交互分支
jest.mock('../../consts/animations', () => ({
  ANIMATION_GROUPS: {
    sleepEnter: 'sleep-enter',
    sleepLoop: 'sleep-loop',
    sleepWake: 'sleep-wake',
    workDisturbed: 'work-disturbed',
    clickPool: ['click'],
    feedPool: ['feed'],
    drag: 'drag',
  },
}));

import { usePetInteractions, type PetInteractionsOptions } from '../usePetInteractions';

/** 构造动画能力切片替身 */
function makeAnimation(): PetInteractionsOptions['animation'] {
  return {
    stageRef: { current: { play: jest.fn() } } as never,
    phaseRef: { current: 'idle' },
    isWorkingRef: { current: false },
    showMessage: jest.fn(),
    clearIdleTimer: jest.fn(),
    playIdleCycle: jest.fn(),
    playSpecial: jest.fn(),
    startWorkLoop: jest.fn(),
    playWorkSpecial: jest.fn(),
  };
}

/** 构造物理驱动器切片替身（本测试只覆盖语音链路，四个方法空实现） */
function makeDriver(): PetInteractionsOptions['driver'] {
  return {
    beginDrag: jest.fn(),
    moveDrag: jest.fn(),
    endDrag: jest.fn(),
    slingshot: jest.fn(),
  };
}

/** 构造点击事件（仅需 preventDefault） */
const clickEvent = { preventDefault: jest.fn() } as never;

describe('usePetInteractions 交互语音', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('单击播报气泡同一句，1.5s 内连点不重复出声', () => {
    const animation = makeAnimation();
    const speak = jest.fn();
    const { result } = renderHook(() =>
      usePetInteractions({ animation, driver: makeDriver(), speakInteraction: speak }),
    );

    act(() => result.current.onClick(clickEvent));
    expect(speak).toHaveBeenCalledTimes(1);
    const spoken = speak.mock.calls[0][0] as string;
    const bubble = (animation.playSpecial as jest.Mock).mock.calls[0][1] as string;
    expect(spoken).toBe(bubble);

    // info 超过双击窗口但仍在语音节流窗口内：气泡再次出现，语音不重复
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    act(() => result.current.onClick(clickEvent));
    expect(animation.playSpecial).toHaveBeenCalledTimes(2);
    expect(speak).toHaveBeenCalledTimes(1);

    // info 越过 1.5s 节流窗口：恢复播报
    act(() => {
      jest.advanceTimersByTime(600);
    });
    act(() => result.current.onClick(clickEvent));
    expect(speak).toHaveBeenCalledTimes(2);
  });

  test('工作中被打扰时播报打扰文案', () => {
    const animation = makeAnimation();
    animation.isWorkingRef.current = true;
    const speak = jest.fn();
    const { result } = renderHook(() =>
      usePetInteractions({ animation, driver: makeDriver(), speakInteraction: speak }),
    );

    act(() => result.current.onClick(clickEvent));

    expect(animation.playWorkSpecial).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledWith('哎呀，别打扰我干活啦…');
  });

  test('睡眠唤醒时播报唤醒文案', () => {
    const animation = makeAnimation();
    animation.phaseRef.current = 'sleep-loop';
    const speak = jest.fn();
    const { result } = renderHook(() =>
      usePetInteractions({ animation, driver: makeDriver(), speakInteraction: speak }),
    );

    act(() => result.current.onClick(clickEvent));

    expect(animation.showMessage).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak.mock.calls[0][0]).toBe((animation.showMessage as jest.Mock).mock.calls[0][0]);
  });

  test('双击喂食播报喂食文案', () => {
    const animation = makeAnimation();
    const speak = jest.fn();
    const { result } = renderHook(() =>
      usePetInteractions({ animation, driver: makeDriver(), speakInteraction: speak }),
    );

    // info 菜单强制喂食跳过冷却；播报与气泡同口径
    act(() => result.current.feed({ force: true }));
    expect(speak).toHaveBeenCalledTimes(1);
    const bubble = (animation.playSpecial as jest.Mock).mock.calls.at(-1)?.[1] as string;
    expect(speak.mock.calls[0][0]).toBe(bubble);
  });
});
