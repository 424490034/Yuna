/**
 * useQuickChatDraftSize — 快速对话输入草稿与自适应宽高。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  QUICK_CHAT_H_PAD,
  QUICK_CHAT_MAX_HEIGHT,
  QUICK_CHAT_MAX_WIDTH,
  QUICK_CHAT_MIN_HEIGHT,
  QUICK_CHAT_MIN_WIDTH,
} from '../quickChat.styles';

/** hook 入参 */
export interface QuickChatDraftSizeOptions {
  /** 是否打开（关闭时复位） */
  open: boolean;
}

/** 草稿与尺寸控制器 */
export interface QuickChatDraftSizeController {
  /** 草稿 */
  draft: string;
  /** 写入草稿 */
  setDraft: (value: string) => void;
  /** 弹框宽度 */
  width: number;
  /** 输入框高度 */
  inputHeight: number;
  /** 输入框引用 */
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

/** 草稿与自适应尺寸 */
export const useQuickChatDraftSize = (
  options: QuickChatDraftSizeOptions,
): QuickChatDraftSizeController => {
  const { open } = options;
  const [draft, setDraft] = useState('');
  const [width, setWidth] = useState(QUICK_CHAT_MIN_WIDTH);
  const [inputHeight, setInputHeight] = useState(QUICK_CHAT_MIN_HEIGHT);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  /** 文本宽度与输入框高度自适应 */
  const resizeInput = useCallback(() => {
    const input = textareaRef.current;
    if (!input) {
      return;
    }
    const style = getComputedStyle(input);
    const canvas = document.createElement('canvas').getContext('2d');
    if (canvas) {
      canvas.font = style.font;
      const textWidth = canvas.measureText(input.value || ' ').width;
      const nextWidth = Math.max(
        QUICK_CHAT_MIN_WIDTH,
        Math.min(Math.ceil(textWidth + QUICK_CHAT_H_PAD), QUICK_CHAT_MAX_WIDTH),
      );
      setWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    }
    const nextHeight = Math.max(
      QUICK_CHAT_MIN_HEIGHT,
      Math.min(input.scrollHeight, QUICK_CHAT_MAX_HEIGHT),
    );
    setInputHeight((prev) => (prev === nextHeight ? prev : nextHeight));
  }, []);

  useLayoutEffect(() => {
    resizeInput();
  }, [draft, resizeInput, width]);

  /** 打开聚焦；关闭复位 */
  useEffect(() => {
    if (!open) {
      setDraft('');
      setWidth(QUICK_CHAT_MIN_WIDTH);
      setInputHeight(QUICK_CHAT_MIN_HEIGHT);
      return;
    }
    const frame = requestAnimationFrame(() => textareaRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return { draft, setDraft, width, inputHeight, textareaRef };
};
