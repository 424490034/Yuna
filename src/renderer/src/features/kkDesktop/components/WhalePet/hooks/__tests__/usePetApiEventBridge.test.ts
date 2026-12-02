/**
 * usePetApiEventBridge.test — 对外 API 事件消费与回执。
 *
 * 覆盖：say 固定文本（含配图/动画/念出/自动清理）、whisper 生成回执、
 * chat=true 走对话通道、bubble-clear 清理、未知类型与空文本显式失败。
 */
import { act, renderHook } from '@testing-library/react';
import {
  PET_API_EVENT_CHANNEL,
  PET_API_REPLY_CHANNEL,
  usePetApiEventBridge,
  type PetApiInboundEvent,
  type UsePetApiEventBridgeOptions,
} from '../usePetApiEventBridge';

/** 事件订阅回调（由 mock 捕获，供用例主动投递） */
let emitEvent: ((payload: unknown) => void) | null = null;
/** 已发送回执 */
const sentReplies: unknown[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  emitEvent = null;
  sentReplies.length = 0;
  (window as unknown as { electron: unknown }).electron = {
    ipcRenderer: {
      on: (channel: string, func: (payload: unknown) => void) => {
        if (channel === PET_API_EVENT_CHANNEL) {
          emitEvent = func;
        }
        return () => {
          emitEvent = null;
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
  jest.useRealTimers();
  delete (window as unknown as { electron?: unknown }).electron;
});

/** 构造 hook 入参 */
const makeOptions = (
  overrides: Partial<UsePetApiEventBridgeOptions> = {},
): UsePetApiEventBridgeOptions => ({
  primaryPetId: 'main',
  say: jest.fn(),
  clear: jest.fn(),
  playAnimation: jest.fn(),
  announce: jest.fn(),
  generateWhisper: jest.fn().mockResolvedValue('碎碎念正文'),
  chatTurn: jest.fn().mockResolvedValue({ ok: true, text: '回复正文' }),
  ...overrides,
});

/** 投递一条事件并等待微任务链走完 */
const deliver = async (event: PetApiInboundEvent): Promise<void> => {
  await act(async () => {
    emitEvent?.(event);
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('usePetApiEventBridge 说话通道', () => {
  it('say 固定文本入气泡并按 requestId 回执成功', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiEventBridge(options));
    await deliver({ petId: 'main', type: 'say', requestId: 'r1', text: '你好' });
    expect(options.say).toHaveBeenCalledWith('main', '你好');
    expect(sentReplies).toEqual([{ requestId: 'r1', ok: true, text: '你好' }]);
  });

  it('say 带配图/动画/念出时一并生效并追加配图标识', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiEventBridge(options));
    await deliver({
      petId: 'main',
      type: 'say',
      requestId: 'r2',
      text: '看这个',
      image: 'smile.webp',
      anim: 'wave',
      speak: true,
    });
    expect(options.say).toHaveBeenCalledWith('main', '看这个\n（配图：smile.webp）');
    expect(options.playAnimation).toHaveBeenCalledWith('wave');
    expect(options.announce).toHaveBeenCalledWith('看这个');
  });

  it('say 指定 durationMs 时到点自动清理气泡', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiEventBridge(options));
    await deliver({ petId: 'main', type: 'say', text: '短句', durationMs: 500 });
    expect(options.clear).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(options.clear).toHaveBeenCalledWith('main');
  });

  it('say 空文本返回 invalid-text', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiEventBridge(options));
    await deliver({ petId: 'main', type: 'say', requestId: 'r3', text: '   ' });
    expect(options.say).not.toHaveBeenCalled();
    expect(sentReplies).toEqual([{ requestId: 'r3', ok: false, error: 'invalid-text' }]);
  });
});

describe('usePetApiEventBridge 生成与对话通道', () => {
  it('whisper 生成正文后入气泡并回执 text', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiEventBridge(options));
    await deliver({ petId: 'main', type: 'whisper', requestId: 'r4' });
    expect(options.generateWhisper).toHaveBeenCalled();
    expect(options.say).toHaveBeenCalledWith('main', '碎碎念正文');
    expect(sentReplies).toEqual([{ requestId: 'r4', ok: true, text: '碎碎念正文' }]);
  });

  it('whisper 正文为空时回执 whisper-empty', async () => {
    const options = makeOptions({ generateWhisper: jest.fn().mockResolvedValue('') });
    renderHook(() => usePetApiEventBridge(options));
    await deliver({ petId: 'main', type: 'whisper', requestId: 'r5' });
    expect(sentReplies).toEqual([{ requestId: 'r5', ok: false, error: 'whisper-empty' }]);
  });

  it('say+chat 走对话通道并回传回复（含动作与配图）', async () => {
    const chatTurn = jest
      .fn()
      .mockResolvedValue({ ok: true, text: '回复正文', action: 'wave', image: 'a.webp' });
    const options = makeOptions({ chatTurn });
    renderHook(() => usePetApiEventBridge(options));
    await deliver({ petId: 'main', type: 'say', requestId: 'r6', text: '在吗', chat: true });
    expect(chatTurn).toHaveBeenCalledWith('在吗', 'main', undefined);
    expect(sentReplies).toEqual([
      { requestId: 'r6', ok: true, text: '回复正文', action: 'wave', image: 'a.webp' },
    ]);
  });

  it('对话失败时回执错误原因', async () => {
    const options = makeOptions({
      chatTurn: jest.fn().mockResolvedValue({ ok: false, text: '', error: 'busy-or-empty' }),
    });
    renderHook(() => usePetApiEventBridge(options));
    await deliver({ petId: 'main', type: 'say', requestId: 'r7', text: '在吗', chat: true });
    expect(sentReplies).toEqual([{ requestId: 'r7', ok: false, error: 'busy-or-empty' }]);
  });
});

describe('usePetApiEventBridge 清理与边界', () => {
  it('bubble-clear 清理气泡（不需要回执也直接生效）', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiEventBridge(options));
    await deliver({ petId: 'sub', type: 'bubble-clear' });
    expect(options.clear).toHaveBeenCalledWith('sub');
  });

  it('未知类型回执 unsupported-type', async () => {
    const options = makeOptions();
    renderHook(() => usePetApiEventBridge(options));
    await deliver({ petId: 'main', type: 'anim' as PetApiInboundEvent['type'], requestId: 'r8' });
    expect(sentReplies).toEqual([{ requestId: 'r8', ok: false, error: 'unsupported-type' }]);
  });

  it('卸载后解绑订阅，不再响应事件', async () => {
    const options = makeOptions();
    const { unmount } = renderHook(() => usePetApiEventBridge(options));
    unmount();
    expect(emitEvent).toBeNull();
  });
});
