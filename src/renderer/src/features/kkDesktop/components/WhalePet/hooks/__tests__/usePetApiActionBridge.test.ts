/**
 * usePetApiActionBridge.test — 对外 API 动作消费与回执。
 *
 * 覆盖：anim（含朝向）、playback（含 wait）、position 归一化换算与模式回退、
 * throw、sleep/wake 幂等与失败、balance 派发、未知类型、卸载解绑。
 */
import { act, renderHook } from '@testing-library/react';
import {
  PET_API_ACTION_CHANNEL,
  PET_API_REPLY_CHANNEL,
  usePetApiActionBridge,
  type PetApiActionEvent,
  type UsePetApiActionBridgeOptions,
} from '../usePetApiActionBridge';

/** 事件订阅回调（mock 捕获） */
let emitAction: ((payload: unknown) => void) | null = null;
/** 已发送回执 */
const sentReplies: unknown[] = [];

beforeEach(() => {
  emitAction = null;
  sentReplies.length = 0;
  (window as unknown as { electron: unknown }).electron = {
    ipcRenderer: {
      on: (channel: string, func: (payload: unknown) => void) => {
        if (channel === PET_API_ACTION_CHANNEL) {
          emitAction = func;
        }
        return () => {
          emitAction = null;
        };
      },
      sendMessage: (channel: string, args?: unknown[]) => {
        if (channel === PET_API_REPLY_CHANNEL) {
          sentReplies.push(...(args ?? []));
        }
      },
    },
  };
});

afterEach(() => {
  delete (window as unknown as { electron?: unknown }).electron;
});

/** 构造 hook 入参 */
const makeOptions = (
  overrides: Partial<UsePetApiActionBridgeOptions> = {},
): UsePetApiActionBridgeOptions => ({
  primaryPetId: 'main',
  playAnimation: jest.fn(() => true),
  readPlayback: jest
    .fn()
    .mockResolvedValue({ currentTime: 1, duration: 2, paused: false, buffering: false, done: false }),
  moveTo: jest.fn(() => ({ x: 12, y: 34 })),
  throwPet: jest.fn(() => true),
  sleep: jest.fn(() => true),
  wake: jest.fn(),
  refreshBalance: jest.fn(),
  ...overrides,
});

/** 投递动作并等待微任务链走完 */
const deliver = async (event: PetApiActionEvent): Promise<void> => {
  await act(async () => {
    emitAction?.(event);
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('anim 与 playback', () => {
  it('anim 播放成功并回执 playbackId', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'anim', requestId: 'a1', name: 'wave' });
    expect(options.playAnimation).toHaveBeenCalledWith('main', 'wave', undefined);
    expect(sentReplies).toEqual([{ requestId: 'a1', ok: true, playbackId: 'main:wave' }]);
  });

  it('anim 指定朝向时调用 setFacing', async () => {
    const setFacing = jest.fn();
    const options = makeOptions({ setFacing });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'anim', name: 'walk', facing: 'right' });
    expect(setFacing).toHaveBeenCalledWith('main', 'right');
  });

  it('anim 缺名称与地址回执 invalid-anim', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'anim', requestId: 'a2' });
    expect(sentReplies).toEqual([{ requestId: 'a2', ok: false, error: 'invalid-anim' }]);
  });

  it('动画不可播回执 anim-not-found', async () => {
    const options = makeOptions({ playAnimation: jest.fn(() => false) });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'anim', requestId: 'a3', name: 'ghost' });
    expect(sentReplies).toEqual([{ requestId: 'a3', ok: false, error: 'anim-not-found' }]);
  });

  it('playback 读取状态（wait 透传）', async () => {
    const readPlayback = makeOptions().readPlayback as jest.Mock;
    const options = makeOptions({ readPlayback });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({
      petId: 'main',
      type: 'playback',
      requestId: 'a4',
      playbackId: 'main:wave',
      wait: true,
      timeoutMs: 2_000,
    });
    expect(readPlayback).toHaveBeenCalledWith('main', 'main:wave', true, 2_000);
    expect(sentReplies[0]).toMatchObject({ requestId: 'a4', ok: true });
  });

  it('playback 缺 id 回执 invalid-playback-id', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'playback', requestId: 'a5' });
    expect(sentReplies).toEqual([
      { requestId: 'a5', ok: false, error: 'invalid-playback-id' },
    ]);
  });

  it('playback 无状态回执 playback-not-found', async () => {
    const options = makeOptions({ readPlayback: jest.fn().mockResolvedValue(undefined) });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'playback', requestId: 'a6', playbackId: 'x' });
    expect(sentReplies).toEqual([
      { requestId: 'a6', ok: false, error: 'playback-not-found' },
    ]);
  });
});

describe('position 与 throw', () => {
  it('position 归一化坐标换算为窗口像素并回传夹取结果', async () => {
    window.innerWidth = 1_000;
    window.innerHeight = 500;
    const moveTo = jest.fn(() => ({ x: 500, y: 250 }));
    const options = makeOptions({ moveTo });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'position', requestId: 'p1', x: 0.5, y: 0.5 });
    expect(moveTo).toHaveBeenCalledWith({ petId: 'main', x: 500, y: 250, mode: 'direct' });
    expect(sentReplies).toEqual([{ requestId: 'p1', ok: true, position: { x: 500, y: 250 } }]);
  });

  it('position 越界归一化值夹取到 0-1', async () => {
    window.innerWidth = 1_000;
    window.innerHeight = 500;
    const moveTo = jest.fn(() => ({ x: 0, y: 0 }));
    const options = makeOptions({ moveTo });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'position', x: 9, y: -9 });
    expect(moveTo).toHaveBeenCalledWith(expect.objectContaining({ x: 1_000, y: 0 }));
  });

  it('position 非法模式回退 direct', async () => {
    window.innerWidth = 100;
    window.innerHeight = 100;
    const moveTo = jest.fn(() => ({ x: 1, y: 1 }));
    const options = makeOptions({ moveTo });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'position', x: 0.1, y: 0.1, mode: 'jump' });
    expect(moveTo).toHaveBeenCalledWith(expect.objectContaining({ mode: 'direct' }));
  });

  it('throw 透传角度与夹取后的力度', async () => {
    const throwPet = jest.fn(() => true);
    const options = makeOptions({ throwPet });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'throw', requestId: 't1', angle: 45, power: 99 });
    expect(throwPet).toHaveBeenCalledWith({ petId: 'main', angle: 45, power: 5 });
    expect(sentReplies).toEqual([{ requestId: 't1', ok: true }]);
  });

  it('throw 被拒绝时回执 throw-rejected', async () => {
    const options = makeOptions({ throwPet: jest.fn(() => false) });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'throw', requestId: 't2', angle: 0, power: 1 });
    expect(sentReplies).toEqual([{ requestId: 't2', ok: false, error: 'throw-rejected' }]);
  });
});

describe('sleep / wake / balance', () => {
  it('sleep 成功', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'sleep', requestId: 's1' });
    expect(options.sleep).toHaveBeenCalledWith('main');
    expect(sentReplies).toEqual([{ requestId: 's1', ok: true }]);
  });

  it('sleep 未配睡姿回执 no-sleep-animations', async () => {
    const options = makeOptions({ sleep: jest.fn(() => false) });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'sleep', requestId: 's2' });
    expect(sentReplies).toEqual([
      { requestId: 's2', ok: false, error: 'no-sleep-animations' },
    ]);
  });

  it('wake 幂等返回成功', async () => {
    const wake = jest.fn();
    const options = makeOptions({ wake });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'wake', requestId: 'w1' });
    expect(wake).toHaveBeenCalledWith('main');
    expect(sentReplies).toEqual([{ requestId: 'w1', ok: true }]);
  });

  it('balance 派发刷新', async () => {
    const refreshBalance = jest.fn();
    const options = makeOptions({ refreshBalance });
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'sub', type: 'balance', requestId: 'b1' });
    expect(refreshBalance).toHaveBeenCalledWith('sub');
    expect(sentReplies).toEqual([{ requestId: 'b1', ok: true }]);
  });

  it('未知类型回执 unsupported-type', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiActionBridge(options));
    await deliver({ petId: 'main', type: 'unknown' as PetApiActionEvent['type'], requestId: 'u1' });
    expect(sentReplies).toEqual([{ requestId: 'u1', ok: false, error: 'unsupported-type' }]);
  });

  it('卸载后解绑订阅', () => {
    const options = makeOptions();
    const { unmount } = renderHook(() => usePetApiActionBridge(options));
    unmount();
    expect(emitAction).toBeNull();
  });
});
