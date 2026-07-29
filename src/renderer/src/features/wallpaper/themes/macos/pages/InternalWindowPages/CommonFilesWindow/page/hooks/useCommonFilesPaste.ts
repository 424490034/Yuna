import { RefObject, useCallback, useEffect, useMemo, useRef } from 'react';

// info 常用文件粘贴交互参数
export type UseCommonFilesPasteProps = {
  shellRef: RefObject<HTMLDivElement | null>;
  onPasteClipboard: () => void | Promise<void>;
};

// info 判断是否为文本输入目标
const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;

  const tagName = target.tagName.toLowerCase();

  return target.isContentEditable || tagName === 'input' || tagName === 'textarea' || tagName === 'select';
};

// info 常用文件剪贴板粘贴交互
export const useCommonFilesPaste = ({
  shellRef,
  onPasteClipboard,
}: UseCommonFilesPasteProps) => {
  // info 聚焦常用文件窗口
  const focusShell = useCallback(() => {
    shellRef.current?.focus();
  }, [shellRef]);

  // info 处理粘贴快捷键
  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const shellElement = shellRef.current;
      const activeElement = document.activeElement;
      const isPasteShortcut = event.key.toLowerCase() === 'v' && (event.ctrlKey || event.metaKey);

      if (!shellElement || !isPasteShortcut) return;
      if (isEditableTarget(event.target)) return;
      if (activeElement instanceof Node && !shellElement.contains(activeElement)) return;

      event.preventDefault();
      onPasteClipboard();
    },
    [onPasteClipboard, shellRef],
  );

  // info 存储最新的键盘事件处理器引用
  const handleKeyDownRef = useRef(handleKeyDown);
  handleKeyDownRef.current = handleKeyDown;

  useEffect(() => {
    // info 通过 ref 调用最新的处理器，避免依赖变化导致重复注册事件
    const handler = (event: KeyboardEvent) => handleKeyDownRef.current(event);
    document.addEventListener('keydown', handler, true);

    return () => {
      document.removeEventListener('keydown', handler, true);
    };
  }, []);

  // info 粘贴交互绑定属性
  const pasteHandlers = useMemo(() => ({
    onMouseDown: focusShell,
  }), [focusShell]);

  return {
    pasteHandlers,
  };
};
