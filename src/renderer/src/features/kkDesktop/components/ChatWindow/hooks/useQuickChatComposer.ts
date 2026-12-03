/**
 * useQuickChatComposer — 快速对话弹框的发送、提示与输入法状态编排。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChatSendState } from './useChatSendState';
import { useQuickChatDraftSize } from './useQuickChatDraftSize';
import {
  useQuickChatAttachmentCapture,
  type QuickChatAttachmentController,
} from './useQuickChatAttachmentCapture';

/** 提示自动收起时间（ms） */
const HINT_MS = 2200;
/** 组合输入刚结束的上屏静默窗（ms） */
const COMPOSITION_SETTLE_MS = 80;

/** hook 入参 */
export interface QuickChatComposerOptions {
  /** 实例 id */
  petId: string;
  /** 是否打开 */
  open: boolean;
  /** 关闭回调（发送成功后调用） */
  onClose: () => void;
}

/** 输入控制器 */
export interface QuickChatComposerController extends QuickChatAttachmentController {
  /** 草稿 */
  draft: string;
  /** 写入草稿 */
  setDraft: (value: string) => void;
  /** 弹框宽度 */
  width: number;
  /** 输入框高度 */
  inputHeight: number;
  /** 临时提示 */
  hint: string;
  /** 错误提示 */
  error: string;
  /** 显示临时提示 */
  flash: (text: string) => void;
  /** 是否发送中 */
  sending: boolean;
  /** 输入框引用 */
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  /** 发送（Enter 触发） */
  send: () => void;
  /** 键盘处理 */
  handleKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  /** 输入法组合开始 */
  onCompositionStart: () => void;
  /** 输入法组合结束 */
  onCompositionEnd: () => void;
}

/** 快速对话输入控制器 */
export const useQuickChatComposer = (
  options: QuickChatComposerOptions,
): QuickChatComposerController => {
  const { petId, open, onClose } = options;
  const [hint, setHint] = useState('');
  const [localError, setLocalError] = useState('');
  const hintTimerRef = useRef<number | null>(null);
  const composingRef = useRef(false);
  const compositionEndedAtRef = useRef(Number.NEGATIVE_INFINITY);
  const sentRef = useRef(false);

  const sendState = useChatSendState({ petId, active: open });
  const draftSize = useQuickChatDraftSize({ open });

  /** 显示临时提示（自动收起） */
  const flash = useCallback((text: string) => {
    setHint(text);
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
    }
    hintTimerRef.current = window.setTimeout(() => {
      hintTimerRef.current = null;
      setHint('');
    }, HINT_MS);
  }, []);

  /** 清空本地错误 */
  const clearError = useCallback(() => setLocalError(''), []);

  /** 附件与截屏 */
  const attachments = useQuickChatAttachmentCapture({ flash, clearError });
  /** 附件清空与草稿复位（稳定引用，供 effect 依赖） */
  const clearAttachments = attachments.clear;
  const resetDraft = draftSize.setDraft;

  /** 提示定时器清理 */
  useEffect(
    () => () => {
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
    },
    [],
  );

  /** 关闭复位 */
  useEffect(() => {
    if (open) {
      return;
    }
    clearAttachments();
    setHint('');
    setLocalError('');
    sentRef.current = false;
  }, [open, clearAttachments]);

  /** 本轮收尾：成功关闭，失败保留提示 */
  useEffect(() => {
    if (!sentRef.current || sendState.sending) {
      return;
    }
    sentRef.current = false;
    if (sendState.sendError) {
      setLocalError(sendState.sendError);
      return;
    }
    clearAttachments();
    resetDraft('');
    onClose();
  }, [sendState.sending, sendState.sendError, onClose, clearAttachments, resetDraft]);

  /** Enter 发送 */
  const send = useCallback(() => {
    const text = draftSize.draft.trim();
    if (!text || sendState.sending) {
      return;
    }
    if (!sendState.send(text, attachments.buildPayload())) {
      setLocalError('还在说上一句呢～');
      return;
    }
    sentRef.current = true;
    setLocalError('');
  }, [draftSize.draft, sendState, attachments]);

  /** 键盘：Enter 发送，Shift+Enter 换行，输入法组合期间让路 */
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key !== 'Enter' || event.shiftKey) {
        return;
      }
      if (event.nativeEvent.isComposing || composingRef.current || event.keyCode === 229) {
        return;
      }
      event.preventDefault();
      if (event.repeat || performance.now() - compositionEndedAtRef.current < COMPOSITION_SETTLE_MS) {
        return;
      }
      send();
    },
    [send],
  );

  /** 输入法组合开始 */
  const onCompositionStart = useCallback(() => {
    composingRef.current = true;
  }, []);

  /** 输入法组合结束 */
  const onCompositionEnd = useCallback(() => {
    composingRef.current = false;
    compositionEndedAtRef.current = performance.now();
  }, []);

  return useMemo(
    () => ({
      ...attachments,
      ...draftSize,
      hint,
      error: sendState.sendError || attachments.error || localError,
      flash,
      sending: sendState.sending,
      send,
      handleKeyDown,
      onCompositionStart,
      onCompositionEnd,
    }),
    [
      attachments,
      draftSize,
      hint,
      sendState.sendError,
      sendState.sending,
      localError,
      flash,
      send,
      handleKeyDown,
      onCompositionStart,
      onCompositionEnd,
    ],
  );
};
