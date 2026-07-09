import { useCallback, useEffect, useRef, useState } from 'react';

// info 弹出层互斥事件名称
const MENUBAR_POPUP_EVENT = 'manage-menubar-open';

// info 菜单栏弹出层互斥锁钩子
export const useMenubarPopupMutex = (
  id: string,
  options?: { keepOpenOnInsideClick?: boolean },
) => {
  // info 弹出层是否打开
  const [isOpen, setIsOpen] = useState<boolean>(false);
  // info 弹出层引用
  const popupRef = useRef<HTMLDivElement>(null);
  // info 上次切换时间戳
  const lastToggleTimeRef = useRef<number>(0);

  // info 打开弹出层
  const open = useCallback(() => {
    setIsOpen(true);
    window.dispatchEvent(
      new CustomEvent<string>(MENUBAR_POPUP_EVENT, { detail: id }),
    );
  }, [id]);

  // info 关闭弹出层
  const close = useCallback(() => {
    setIsOpen(false);
  }, []);

  // info 切换弹出层状态
  const toggle = useCallback(() => {
    lastToggleTimeRef.current = Date.now();
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        window.dispatchEvent(
          new CustomEvent<string>(MENUBAR_POPUP_EVENT, { detail: id }),
        );
      }
      return next;
    });
  }, [id]);

  // info 监听其他弹出层打开事件，自动关闭当前弹出层
  useEffect(() => {
    const handler = (evt: Event) => {
      const detail = (evt as CustomEvent<string>).detail;
      if (detail !== id) {
        setIsOpen(false);
      }
    };
    window.addEventListener(MENUBAR_POPUP_EVENT, handler as EventListener);
    return () => {
      window.removeEventListener(
        MENUBAR_POPUP_EVENT,
        handler as EventListener,
      );
    };
  }, [id]);

  // info 弹出层打开时监听文档点击事件，点击外部关闭
  useEffect(() => {
    if (!isOpen) return;
    const handleDocClick = (e: MouseEvent) => {
      // info 如果点击发生在 toggle 操作后的短时间内（200ms），则忽略
      // info 这可以防止：
      // info 1. 打开时，冒泡的点击事件立即触发关闭
      // info 2. 关闭时，点击触发按钮导致 toggle 和 click handler 冲突
      if (Date.now() - lastToggleTimeRef.current < 200) {
        return;
      }

      if (
        options?.keepOpenOnInsideClick &&
        popupRef.current?.contains(e.target as Node)
      ) {
        return;
      }
      setIsOpen(false);
    };

    window.addEventListener('click', handleDocClick);
    return () => {
      window.removeEventListener('click', handleDocClick as EventListener);
    };
  }, [isOpen, options?.keepOpenOnInsideClick]);

  return { isOpen, open, close, toggle, popupRef };
};
