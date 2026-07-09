import { useCallback, useEffect, useRef, useState } from 'react';

export const useMenubarPopupMutex = (
  id: string,
  options?: { keepOpenOnInsideClick?: boolean },
) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const popupRef = useRef<HTMLDivElement>(null);
  const lastToggleTimeRef = useRef<number>(0);

  const open = useCallback(() => {
    setIsOpen(true);
    window.dispatchEvent(
      new CustomEvent<string>('macos-menubar-open', { detail: id }),
    );
  }, [id]);

  const close = useCallback(() => {
    setIsOpen(false);
  }, []);

  const toggle = useCallback(() => {
    lastToggleTimeRef.current = Date.now();
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        window.dispatchEvent(
          new CustomEvent<string>('macos-menubar-open', { detail: id }),
        );
      }
      return next;
    });
  }, [id]);

  useEffect(() => {
    const handler = (evt: Event) => {
      const detail = (evt as CustomEvent<string>).detail;
      if (detail !== id) {
        setIsOpen(false);
      }
    };
    window.addEventListener('macos-menubar-open', handler as EventListener);
    return () => {
      window.removeEventListener(
        'macos-menubar-open',
        handler as EventListener,
      );
    };
  }, [id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleDocClick = (e: MouseEvent) => {
      // 如果点击发生在 toggle 操作后的短时间内（200ms），则忽略
      // 这可以防止：
      // 1. 打开时，冒泡的点击事件立即触发关闭
      // 2. 关闭时，点击触发按钮导致 toggle 和 click handler 冲突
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
