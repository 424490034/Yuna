/**
 * usePetLocalLoop.sleepWake.test.ts — 次实例唤醒动画取睡姿套 end 段测试。
 * 验证：toggleSleep 唤醒段与入睡同一套（取该套 end 段，不再硬编码默认唤醒段），
 * 未挑中睡姿套（空池）时直接回待机。
 */
import { act, renderHook } from '@testing-library/react';

// info animations 模块含 import.meta.glob（ts-jest CJS 环境不支持），stub 隔离（packRegistry 依赖链）
jest.mock('../../consts/animations', () => ({
  getAnimationUrl: jest.fn(() => ''),
  shouldMirror: jest.fn(() => false),
}));

import { usePetLocalLoop } from '../usePetLocalLoop';

/** stage 替身（记录每次播放与结束回调） */
const createStage = () => {
  /** 播放记录 */
  const plays: { name: string; options?: { onEnded?: () => void; loop?: boolean } }[] = [];
  return {
    plays,
    controller: {
      play: (name: string, options?: { onEnded?: () => void; loop?: boolean }) => {
        plays.push({ name, options });
      },
      stop: () => undefined,
      getAnim: () => plays[plays.length - 1]?.name ?? '',
      hasPending: () => false,
      getFacing: (): 'left' | 'right' => 'left',
      getPlayback: () => null,
    },
  };
};

/** 睡姿套夹具（start/loop/end 各单元素，随机不扰动选中项） */
const SETS = [{ start: ['甲入睡'], loop: ['甲睡循环'], end: ['甲唤醒'] }];

describe('usePetLocalLoop 唤醒段来源', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('唤醒播入睡同套 end 段（甲套 → 甲唤醒），不播硬编码默认唤醒段', () => {
    /** 随机恒 0：待机池取首项，睡姿套取首套 */
    const spy = jest.spyOn(Math, 'random').mockReturnValue(0);
    const stage = createStage();
    const { result } = renderHook(() =>
      usePetLocalLoop({
        enabled: true,
        getStage: () => stage.controller,
        onSay: () => undefined,
        sleepSets: SETS,
        sleepTalkMs: 0,
      }),
    );
    act(() => {
      result.current.toggleSleep();
    });
    /** 挂载首播待机 + 入睡段 */
    expect(stage.plays.map((p) => p.name)).toEqual(['东张西望', '甲入睡']);
    /** 入睡段播完 → 进 loop 段 */
    act(() => {
      stage.plays[1].options?.onEnded?.();
    });
    expect(stage.plays.map((p) => p.name)).toEqual(['东张西望', '甲入睡', '甲睡循环']);
    /** 唤醒：播同套 end 段「甲唤醒」 */
    act(() => {
      result.current.toggleSleep();
    });
    expect(stage.plays.map((p) => p.name)).toEqual(['东张西望', '甲入睡', '甲睡循环', '甲唤醒']);
    expect(stage.plays.some((p) => p.name === '睡觉第三段')).toBe(false);
    spy.mockRestore();
  });

  it('空睡姿池入睡直接回待机，不出现硬编码唤醒段', () => {
    const stage = createStage();
    const { result } = renderHook(() =>
      usePetLocalLoop({
        enabled: true,
        getStage: () => stage.controller,
        onSay: () => undefined,
        sleepSets: [],
        sleepTalkMs: 0,
      }),
    );
    act(() => {
      result.current.toggleSleep();
    });
    /** 空池入睡：无入睡段，回待机（挂载首播 + 入睡回退各一次） */
    expect(stage.plays.length).toBe(2);
    expect(stage.plays.some((p) => p.name === '睡觉第三段')).toBe(false);
  });

  it('包层入睡/醒来台词随包接管（未提供时保持内置文案）', () => {
    const stage = createStage();
    /** 说话记录 */
    const said: string[] = [];
    const { result } = renderHook(() =>
      usePetLocalLoop({
        enabled: true,
        getStage: () => stage.controller,
        onSay: (text: string) => said.push(text),
        sleepSets: SETS,
        packSleepPhrases: { sleepEnter: ['包内晚安'], sleepWake: ['包内早呀'] },
        sleepTalkMs: 0,
      }),
    );
    // info 入睡：包层 sleepEnter 优先
    act(() => {
      result.current.toggleSleep();
    });
    expect(said).toContain('包内晚安');
    // info 唤醒：包层 sleepWake 优先
    act(() => {
      result.current.toggleSleep();
    });
    expect(said).toContain('包内早呀');
  });
});
