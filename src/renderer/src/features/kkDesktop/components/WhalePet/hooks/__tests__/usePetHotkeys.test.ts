/**
 * usePetHotkeys.test.ts — 悬停快捷键分发测试。
 *
 * 覆盖：悬停时 T/D 派发 pet-hotkey 事件（携带实例 id）、S 调睡觉切换回调、
 * 非悬停时不响应、离开后停止响应。
 */
import { act, renderHook } from '@testing-library/react';
import {
  PET_HOTKEY_CHAT_EVENT,
  PET_HOTKEY_TODOS_EVENT,
  usePetHotkeys,
  type PetHotkeyDetail,
} from '../usePetHotkeys';

/** 收集分发出的 CustomEvent */
const collectEvents = (name: string): CustomEvent<PetHotkeyDetail>[] => {
  /** 事件收集器 */
  const events: CustomEvent<PetHotkeyDetail>[] = [];
  window.addEventListener(name, (event) => {
    events.push(event as CustomEvent<PetHotkeyDetail>);
  });
  return events;
};

describe('usePetHotkeys 悬停快捷键', () => {
  it('悬停时按 T/D 派发事件并携带实例 id', () => {
    const chatEvents = collectEvents(PET_HOTKEY_CHAT_EVENT);
    const todosEvents = collectEvents(PET_HOTKEY_TODOS_EVENT);
    const { result } = renderHook(() =>
      usePetHotkeys({ petId: 'main', onSleepToggle: () => undefined }),
    );

    act(() => {
      result.current.onPointerEnter();
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'T' }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }));
    });

    expect(chatEvents).toHaveLength(1);
    expect(chatEvents[0].detail).toEqual({ petId: 'main' });
    expect(todosEvents).toHaveLength(1);
    expect(todosEvents[0].detail).toEqual({ petId: 'main' });
  });

  it('悬停时按 S 调用睡觉切换回调', () => {
    const onSleepToggle = jest.fn();
    const { result } = renderHook(() => usePetHotkeys({ petId: 'main', onSleepToggle }));

    act(() => {
      result.current.onPointerEnter();
    });
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));
    });

    expect(onSleepToggle).toHaveBeenCalledTimes(1);
  });

  it('未悬停时不响应任何快捷键', () => {
    const chatEvents = collectEvents(PET_HOTKEY_CHAT_EVENT);
    const onSleepToggle = jest.fn();
    const { result } = renderHook(() => usePetHotkeys({ petId: 'main', onSleepToggle }));

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 't' }));
    });
    expect(chatEvents).toHaveLength(0);

    act(() => {
      result.current.onPointerEnter();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's' }));
    });
    expect(onSleepToggle).toHaveBeenCalledTimes(1);
  });

  it('离开悬停后停止响应', () => {
    const chatEvents = collectEvents(PET_HOTKEY_CHAT_EVENT);
    const { result } = renderHook(() =>
      usePetHotkeys({ petId: 'main', onSleepToggle: () => undefined }),
    );

    act(() => {
      result.current.onPointerEnter();
      result.current.onPointerLeave();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 't' }));
    });

    expect(chatEvents).toHaveLength(0);
  });
});
