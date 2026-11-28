/**
 * usePetEventHandlers.menu.test.tsx — 菜单动作分发与快捷键事件消费路由测试。
 * 覆盖：handleMenuAction 逐 id 分发（回调调用/CustomEvent 派发）、
 * T/D 快捷键事件消费路由回调、pet-menu:action 集成链路。
 */
jest.mock('../../../../../../apis/ai/ideVoice', () => ({
  useIdeVoiceSpeak: () => [{}, jest.fn().mockResolvedValue({ data: { ok: true } })],
}));

jest.mock('../../consts/animations', () => ({
  ANIMATION_GROUPS: new Proxy({}, { get: (_target, prop: string) => prop }),
}));

import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import {
  usePetEventHandlers,
  type PetEventHandlersOptions,
  type PetMenuActionHooks,
} from '../usePetEventHandlers';
import {
  isPetMenuActionId,
  PET_BALANCE_REFRESH_EVENT,
  PET_CHAT_OPEN_EVENT,
  PET_MENU_ACTION_EVENT,
  PET_TODOS_OPEN_EVENT,
  PET_WEATHER_REFRESH_EVENT,
  type PetMenuActionDetail,
} from '../../petMenuModel';

/** 构造最小 handlers 入参（hooks 注入回调可选） */
const makeOptions = (hooks?: PetMenuActionHooks): PetEventHandlersOptions => {
  /** 阶段引用 */
  const phaseRef: MutableRefObject<string> = { current: 'idle' };
  /** 工作中引用 */
  const isWorkingRef: MutableRefObject<boolean> = { current: false };
  return {
    animation: {
      phaseRef,
      isWorkingRef,
      showMessage: jest.fn(),
      playIdleCycle: jest.fn(),
      playSpecial: jest.fn(),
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
        },
      },
    } as PetEventHandlersOptions['settings'],
    reminderSettingsRef: { current: null },
    workOutput: {
      displayText: '',
      isTyping: false,
      pushText: jest.fn(),
      stop: jest.fn(),
    },
    voiceVolume: 0,
    menuActionHooks: hooks,
  };
};

/** 事件收集器（每用例重建并注册监听，先于派发） */
const makeCollector = (name: string): CustomEvent[] => {
  /** 收集数组 */
  const events: CustomEvent[] = [];
  window.addEventListener(name, (event) => {
    events.push(event as CustomEvent);
  });
  return events;
};

describe('usePetEventHandlers handleMenuAction', () => {
  it('weather 分发 pet-weather:refresh 并携带 petId', () => {
    /** 天气事件收集器 */
    const events = makeCollector(PET_WEATHER_REFRESH_EVENT);
    const { result } = renderHook(() => usePetEventHandlers(makeOptions()));
    act(() => {
      result.current.handleMenuAction('weather', 'main');
    });
    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ petId: 'main' });
  });

  it('balance 分发 pet-balance:refresh 并携带 petId', () => {
    /** 余额事件收集器 */
    const events = makeCollector(PET_BALANCE_REFRESH_EVENT);
    const { result } = renderHook(() => usePetEventHandlers(makeOptions()));
    act(() => {
      result.current.handleMenuAction('balance', 'main');
    });
    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ petId: 'main' });
  });

  it('todos 分发 pet-todos:open 并携带 petId', () => {
    /** 待办事件收集器 */
    const events = makeCollector(PET_TODOS_OPEN_EVENT);
    const { result } = renderHook(() => usePetEventHandlers(makeOptions()));
    act(() => {
      result.current.handleMenuAction('todos', 'main');
    });
    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ petId: 'main' });
  });

  it('sleep/home/manage 回调被调用且不派发事件', () => {
    /** 天气事件收集器（验证零派发） */
    const weatherEvents = makeCollector(PET_WEATHER_REFRESH_EVENT);
    /** 睡觉回调 */
    const onSleepToggle = jest.fn();
    /** 回原位回调 */
    const onResetPosition = jest.fn();
    /** 宠物管理回调 */
    const onOpenSettings = jest.fn();
    const { result } = renderHook(
      () => usePetEventHandlers(makeOptions({ onSleepToggle, onResetPosition, onOpenSettings })),
    );
    act(() => {
      result.current.handleMenuAction('sleep', 'main');
      result.current.handleMenuAction('home', 'main');
      result.current.handleMenuAction('manage', 'main');
    });
    expect(onSleepToggle).toHaveBeenCalledTimes(1);
    expect(onResetPosition).toHaveBeenCalledTimes(1);
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(weatherEvents).toHaveLength(0);
  });

  it('无注入回调时 sleep/home/manage 静默不抛错', () => {
    const { result } = renderHook(() => usePetEventHandlers(makeOptions()));
    expect(() => {
      act(() => {
        result.current.handleMenuAction('sleep', 'main');
        result.current.handleMenuAction('home', 'main');
        result.current.handleMenuAction('manage', 'main');
      });
    }).not.toThrow();
  });

  it('unknown 动作不派发不回调', () => {
    /** 天气事件收集器（验证零派发） */
    const weatherEvents = makeCollector(PET_WEATHER_REFRESH_EVENT);
    /** 睡觉回调（防误触） */
    const onSleepToggle = jest.fn();
    const { result } = renderHook(() => usePetEventHandlers(makeOptions({ onSleepToggle })));
    act(() => {
      result.current.handleMenuAction('unknown-x', 'main');
    });
    expect(onSleepToggle).not.toHaveBeenCalled();
    expect(weatherEvents).toHaveLength(0);
  });
});

describe('usePetEventHandlers 快捷键消费路由', () => {
  it('pet-hotkey:chat 事件触发 onHotkeyChat 回调并携带 petId', () => {
    /** 开聊回调 */
    const onHotkeyChat = jest.fn();
    renderHook(() => usePetEventHandlers(makeOptions({ onHotkeyChat })));
    act(() => {
      window.dispatchEvent(
        new CustomEvent('pet-hotkey:chat', { detail: { petId: 'main' } }),
      );
    });
    expect(onHotkeyChat).toHaveBeenCalledTimes(1);
    expect(onHotkeyChat).toHaveBeenCalledWith({ petId: 'main' });
  });

  it('pet-hotkey:todos 事件转发为 pet-todos:open 分发', () => {
    /** 待办事件收集器 */
    const events = makeCollector(PET_TODOS_OPEN_EVENT);
    renderHook(() => usePetEventHandlers(makeOptions()));
    act(() => {
      window.dispatchEvent(
        new CustomEvent('pet-hotkey:todos', { detail: { petId: 'main' } }),
      );
    });
    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ petId: 'main' });
  });
});

describe('pet-menu:action 集成链路', () => {
  it('window 派发 pet-menu:action 经消费路由触发 weather 事件', () => {
    /** 天气事件收集器 */
    const events = makeCollector(PET_WEATHER_REFRESH_EVENT);
    renderHook(() => usePetEventHandlers(makeOptions()));
    act(() => {
      window.dispatchEvent(
        new CustomEvent<PetMenuActionDetail>(PET_MENU_ACTION_EVENT, {
          detail: { action: 'weather', petId: 'main' },
        }),
      );
    });
    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ petId: 'main' });
  });

  it('window 派发 pet-menu:action chat 动作打开对话窗事件', () => {
    /** 对话窗事件收集器 */
    const events = makeCollector(PET_CHAT_OPEN_EVENT);
    renderHook(() => usePetEventHandlers(makeOptions()));
    act(() => {
      window.dispatchEvent(
        new CustomEvent<PetMenuActionDetail>(PET_MENU_ACTION_EVENT, {
          detail: { action: 'chat', petId: 'main' },
        }),
      );
    });
    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ petId: 'main' });
  });

  it('右键「对话」菜单项为扩展动作（点击会派发 pet-menu:action）', () => {
    expect(isPetMenuActionId('chat')).toBe(true);
  });

  it('window 派发 pet-menu:action sleep 动作触发注入回调', () => {
    /** 睡觉回调 */
    const onSleepToggle = jest.fn();
    renderHook(() => usePetEventHandlers(makeOptions({ onSleepToggle })));
    act(() => {
      window.dispatchEvent(
        new CustomEvent<PetMenuActionDetail>(PET_MENU_ACTION_EVENT, {
          detail: { action: 'sleep', petId: 'main' },
        }),
      );
    });
    expect(onSleepToggle).toHaveBeenCalledTimes(1);
  });
});
