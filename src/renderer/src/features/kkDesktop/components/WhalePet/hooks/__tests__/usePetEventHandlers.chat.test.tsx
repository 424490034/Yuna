/**
 * usePetEventHandlers.chat.test.tsx — 对话入口接线测试。
 * 覆盖：注入内核 send 被调用、回复进气泡（含配图名）、动作联动点播、失败给错误气泡不静默、
 * T 键经总线触发对话、空文本不发送。
 */
jest.mock('../../../../../../apis/ai/ideVoice', () => ({
  useIdeVoiceSpeak: () => [{}, jest.fn().mockResolvedValue({ data: { ok: true } })],
}));

jest.mock('../../consts/animations', () => ({
  ANIMATION_GROUPS: new Proxy({}, { get: (_target, prop: string) => prop }),
}));

jest.mock('../../consts/animationConfig', () => ({
  DEFAULT_ANIMATIONS: {
    categories: [
      { key: 'pat', items: ['女仆屈膝礼仪'] },
      { key: 'feed', items: ['吃小鱼干'] },
    ],
  },
}));

// info 对话内核以桩替代（本用例只测接线：send 调用与结果消费）
jest.mock('../usePetChat', () => ({
  usePetChat: jest.fn(() => ({ send: jest.fn(), history: [], loading: false, error: null })),
  parseMemeManifest: jest.fn(() => ({ entries: [] })),
  resolvePetPersona: jest.fn((layers: { instance?: string; pack?: string; default?: string }) => {
    const instance = layers.instance?.trim() ?? '';
    if (instance) {
      return instance;
    }
    const pack = layers.pack?.trim() ?? '';
    return pack || layers.default?.trim() || '内置默认人设';
  }),
}));

import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import {
  PET_CHAT_SEND_EVENT,
  usePetEventHandlers,
  type PetEventHandlersOptions,
  type PetChatSendDetail,
} from '../usePetEventHandlers';

/** 构造最小入参（对话内核可注入） */
const makeOptions = (
  chat?: PetEventHandlersOptions['chat'],
): PetEventHandlersOptions & { showMessage: jest.Mock; playSpecial: jest.Mock } => {
  /** 阶段引用 */
  const phaseRef: MutableRefObject<string> = { current: 'idle' };
  /** 工作引用 */
  const isWorkingRef: MutableRefObject<boolean> = { current: false };
  /** 气泡记录 */
  const showMessage = jest.fn();
  /** 动画点播记录 */
  const playSpecial = jest.fn();
  return {
    animation: {
      phaseRef,
      isWorkingRef,
      showMessage,
      playIdleCycle: jest.fn(),
      playSpecial,
      startWorkLoop: jest.fn(),
      stopWorkLoop: jest.fn(),
      playWorkSpecial: jest.fn(),
    } as unknown as PetEventHandlersOptions['animation'],
    settings: {
      settingsRef: {
        current: {
          enabled: true,
          soundEnabled: false,
          soundVolume: 0,
          soundDataUrl: '',
          subagentBubble: true,
          bubbleNotice: true,
          pets: [],
          ai: { chatMemoryRounds: 10, chatImageEnabled: false, chatImageLimit: 20 },
        },
      },
    } as unknown as PetEventHandlersOptions['settings'],
    reminderSettingsRef: { current: null },
    workOutput: {
      displayText: '',
      isTyping: false,
      pushText: jest.fn(),
      stop: jest.fn(),
    },
    voiceVolume: 0,
    chat,
    showMessage,
    playSpecial,
  };
};

/** 派发一轮对话总线事件 */
const fireChatSend = (text: string): void => {
  act(() => {
    window.dispatchEvent(
      new CustomEvent<PetChatSendDetail>(PET_CHAT_SEND_EVENT, {
        detail: { petId: 'main', text },
      }),
    );
  });
};

describe('usePetEventHandlers 对话入口接线', () => {
  it('对话总线触发注入内核 send，回复进气泡并点播动作', async () => {
    /** 注入内核 send */
    const send = jest.fn().mockResolvedValue({ ok: true, text: '好呀', action: '女仆屈膝礼仪' });
    /** 入参（含气泡/点播记录） */
    const options = makeOptions({ send });
    renderHook(() => usePetEventHandlers(options));
    fireChatSend('在吗');
    // info 异步收敛回复：等待本轮处理完成
    await act(async () => {
      await Promise.resolve();
    });
    expect(send).toHaveBeenCalledWith('在吗');
    expect(options.showMessage).toHaveBeenCalledWith('好呀');
    expect(options.playSpecial).toHaveBeenCalledWith('女仆屈膝礼仪');
  });

  it('回复配图时气泡带图名', async () => {
    /** 注入内核 send（带配图） */
    const send = jest.fn().mockResolvedValue({ ok: true, text: '嘿嘿', image: '开心' });
    /** 入参 */
    const options = makeOptions({ send });
    renderHook(() => usePetEventHandlers(options));
    fireChatSend('讲个笑话');
    await act(async () => {
      await Promise.resolve();
    });
    expect(options.showMessage).toHaveBeenCalledWith('嘿嘿\n（配图：开心）');
  });

  it('失败时给错误气泡（不静默）', async () => {
    /** 注入内核 send（失败） */
    const send = jest.fn().mockResolvedValue({ ok: false, text: '', error: '模型不可用' });
    /** 入参 */
    const options = makeOptions({ send });
    renderHook(() => usePetEventHandlers(options));
    fireChatSend('你好');
    await act(async () => {
      await Promise.resolve();
    });
    expect(options.showMessage).toHaveBeenCalledWith('对话出错了…\n模型不可用');
  });

  it('空文本不触发发送', async () => {
    /** 注入内核 send */
    const send = jest.fn();
    renderHook(() => usePetEventHandlers(makeOptions({ send })));
    fireChatSend('   ');
    await act(async () => {
      await Promise.resolve();
    });
    expect(send).not.toHaveBeenCalled();
  });
});
