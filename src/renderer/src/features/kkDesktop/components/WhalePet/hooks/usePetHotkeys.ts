/**
 * usePetHotkeys — 悬停快捷键分发（T 开聊 / D 待办 / S 睡觉切换）。
 *
 * T/D 仅派发 window 级 CustomEvent（消费方在 Task 8/9/14 接线，本任务只保证事件发出）；
 * S 调用既有睡觉切换回调。仅当指针悬停宠物时响应。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** 快捷键开聊事件名（悬停按 T 分发；消费方 Task 8/9 接线） */
export const PET_HOTKEY_CHAT_EVENT = 'pet-hotkey:chat';
/** 快捷键待办事件名（悬停按 D 分发；消费方 Task 14 接线） */
export const PET_HOTKEY_TODOS_EVENT = 'pet-hotkey:todos';

/** 快捷键事件负载 */
export type PetHotkeyDetail = {
  /** 触发实例 id */
  petId: string;
};

/** 快捷键入参 */
export type PetHotkeysOptions = {
  /** 触发实例 id（事件负载携带） */
  petId: string;
  /** 睡觉切换回调（S 键） */
  onSleepToggle: () => void;
};

/** 悬停快捷键控制器 */
export type PetHotkeysController = {
  /** 是否悬停中 */
  hovered: boolean;
  /** 指针进入宠物区 */
  onPointerEnter: () => void;
  /** 指针离开宠物区 */
  onPointerLeave: () => void;
};

/** 悬停快捷键分发（window keydown 监听 + 悬停门禁） */
export const usePetHotkeys = (options: PetHotkeysOptions): PetHotkeysController => {
  /** 最新入参引用（keydown 闭包读取免重挂监听） */
  const optionsRef = useRef(options);
  optionsRef.current = options;
  /** 是否悬停中 */
  const [hovered, setHovered] = useState(false);
  /** 悬停标记引用（监听器免闭包过期） */
  const hoveredRef = useRef(false);

  /** 指针进入宠物区 */
  const onPointerEnter = useCallback(() => {
    hoveredRef.current = true;
    setHovered(true);
  }, []);

  /** 指针离开宠物区 */
  const onPointerLeave = useCallback(() => {
    hoveredRef.current = false;
    setHovered(false);
  }, []);

  /** 悬停期间监听 T/D/S 分发 */
  useEffect(() => {
    /** 键盘按下分发 */
    const onKeyDown = (event: KeyboardEvent): void => {
      // 非悬停、长按重复或修饰键组合（Ctrl/Alt/Meta 系统快捷键冲突）不响应
      if (!hoveredRef.current || event.repeat || event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }
      /** 按键小写归一 */
      const key = event.key.toLowerCase();
      const { petId, onSleepToggle } = optionsRef.current;
      if (key === 't') {
        window.dispatchEvent(
          new CustomEvent<PetHotkeyDetail>(PET_HOTKEY_CHAT_EVENT, { detail: { petId } }),
        );
        return;
      }
      if (key === 'd') {
        window.dispatchEvent(
          new CustomEvent<PetHotkeyDetail>(PET_HOTKEY_TODOS_EVENT, { detail: { petId } }),
        );
        return;
      }
      if (key === 's') {
        onSleepToggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return { hovered, onPointerEnter, onPointerLeave };
};
