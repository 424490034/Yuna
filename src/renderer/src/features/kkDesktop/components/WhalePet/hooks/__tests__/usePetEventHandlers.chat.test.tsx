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

// info 对话入口内部 RPC 以桩替代（注入内核路径不发起真实请求）
jest.mock('../../../../../../apis/ai/petDesktop', () => ({
  usePetChatMemoryRpc: jest.fn(() => [{}, jest.fn()]),
  usePetChatRpc: jest.fn(() => [{}, jest.fn()]),
}));

// info 人设与表情包解析保持真实实现（纯函数），入口内核已由注入内核替代
jest.mock('../usePetChat', () => ({
  usePetChat: jest.fn(() => ({ send: jest.fn(), history: [], loading: false, error: null })),
}));

import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import {
  PET_CHAT_SEND_EVENT,
  usePetEventHandlers,
  type PetEventHandlersOptions,
  type PetChatSendDetail,
} from '../usePetEventHandlers';
import { PET_CHAT_REPLY_EVENT, type PetChatReplyDetail } from '../../petMenuModel';
import { PET_CHAT_BUSY_HINT } from '../usePetChatEntry';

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
const fireChatSend = (text: string, petId = 'main'): void => {
  act(() => {
    window.dispatchEvent(
      new CustomEvent<PetChatSendDetail>(PET_CHAT_SEND_EVENT, {
        detail: { petId, text },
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

  it('忙态不渲染错误气泡（轻微提示）', async () => {
    /** 注入内核 send（忙态） */
    const send = jest.fn().mockResolvedValue({ ok: false, text: '', error: 'busy-or-empty' });
    /** 入参 */
    const options = makeOptions({ send });
    renderHook(() => usePetEventHandlers(options));
    fireChatSend('你好');
    await act(async () => {
      await Promise.resolve();
    });
    expect(options.showMessage).toHaveBeenCalledWith(PET_CHAT_BUSY_HINT);
    expect(options.showMessage).not.toHaveBeenCalledWith(
      expect.stringContaining('对话出错了'),
    );
  });

  it('多实例：detail.petId 透传到注入内核的按实例分派', async () => {
    /** 注入内核 send（单实例） */
    const send = jest.fn().mockResolvedValue({ ok: true, text: '不该被调用' });
    /** 注入内核 sendTurn（按实例） */
    const sendTurn = jest.fn().mockResolvedValue({ ok: true, text: '二号回你' });
    /** 入参 */
    const options = makeOptions({ send, sendTurn });
    renderHook(() => usePetEventHandlers(options));
    fireChatSend('在吗', 'second');
    await act(async () => {
      await Promise.resolve();
    });
    expect(sendTurn).toHaveBeenCalledWith('在吗', 'second');
    expect(send).not.toHaveBeenCalled();
    expect(options.showMessage).toHaveBeenCalledWith('二号回你');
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

  it('附件随本轮派发给内核', async () => {
    /** 注入内核 send */
    const send = jest.fn().mockResolvedValue({ ok: true, text: '收到图了' });
    renderHook(() => usePetEventHandlers(makeOptions({ send })));
    /** 本轮附件 */
    const attachment = {
      attachmentId: 'abcd.png',
      relPath: 'pet-attachments/abcd.png',
      kind: 'image_ref' as const,
      sha256: 'deadbeef',
    };
    act(() => {
      window.dispatchEvent(
        new CustomEvent<PetChatSendDetail>(PET_CHAT_SEND_EVENT, {
          detail: { petId: 'main', text: '看这张', attachment },
        }),
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(send).toHaveBeenCalledWith('看这张', attachment);
  });

  it('一轮收尾派发 PET_CHAT_REPLY_EVENT（携带成功标记）', async () => {
    /** 收尾事件收集 */
    const replies: PetChatReplyDetail[] = [];
    window.addEventListener(PET_CHAT_REPLY_EVENT, (event) => {
      replies.push((event as CustomEvent<PetChatReplyDetail>).detail);
    });
    /** 注入内核 send */
    const send = jest.fn().mockResolvedValue({ ok: true, text: '好呀' });
    renderHook(() => usePetEventHandlers(makeOptions({ send })));
    fireChatSend('在吗');
    await act(async () => {
      await Promise.resolve();
    });
    expect(replies).toEqual([{ petId: 'main', ok: true }]);
  });
});
