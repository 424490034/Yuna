/**
 * useChatPanelComposer — 对话面板输入编排（草稿 / 附件 / 截屏 / 输入法回车发送 / 忙态）。
 *
 * 发送复用全局对话事件总线（pet-chat:send），回复由内核落盘后派发 pet-chat:reply；
 * 成功收尾后清空草稿与附件并通知调用方刷新列表。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useChatSendState } from '../../ChatWindow/hooks/useChatSendState';
import {
  useQuickChatAttachmentCapture,
  type QuickChatAttachmentController,
} from '../../ChatWindow/hooks/useQuickChatAttachmentCapture';
import { PET_CHAT_REPLY_EVENT, type PetChatReplyDetail } from '../../WhalePet/petMenuModel';

/** 提示自动收起时间（毫秒） */
const HINT_MS = 2200;
/** 输入法组合刚结束的静默窗（毫秒） */
const COMPOSITION_SETTLE_MS = 80;
/** 输入框最小/最大高度（px） */
const INPUT_MIN_HEIGHT = 40;
const INPUT_MAX_HEIGHT = 160;

/** hook 入参 */
export interface UseChatPanelComposerOptions {
  /** 当前实例 id */
  petId: string;
  /** 面板是否打开 */
  open: boolean;
  /** 一轮成功后回调（刷新历史） */
  onSent: () => void;
}

/** hook 控制器 */
export interface ChatPanelComposerController {
  /** 草稿 */
  draft: string;
  /** 写入草稿 */
  setDraft: (value: string) => void;
  /** 输入框引用 */
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  /** 输入框高度（自适应） */
  inputHeight: number;
  /** 临时提示 */
  hint: string;
  /** 错误提示 */
  error: string;
  /** 是否发送中 */
  sending: boolean;
  /** 发送 */
  send: () => void;
  /** 键盘处理（Enter 发送 / Shift+Enter 换行 / 输入法让路） */
  handleKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  /** 输入法组合开始 */
  onCompositionStart: () => void;
  /** 输入法组合结束 */
  onCompositionEnd: () => void;
  /** 附件控制器（传图/截屏/粘贴/拖拽/预览） */
  attachments: QuickChatAttachmentController;
  /** 选择文件 */
  handlePickFile: (file: File) => void;
}

/** 对话面板输入控制器 */
export const useChatPanelComposer = (
  options: UseChatPanelComposerOptions,
): ChatPanelComposerController => {
  const { petId, open, onSent } = options;
  /** 草稿 */
  const [draft, setDraft] = useState('');
  /** 临时提示 */
  const [hint, setHint] = useState('');
  /** 本地错误（忙态等） */
  const [localError, setLocalError] = useState('');
  /** 输入框高度 */
  const [inputHeight, setInputHeight] = useState(INPUT_MIN_HEIGHT);
  /** 输入框引用 */
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** 输入法组合标记 */
  const composingRef = useRef(false);
  /** 组合结束时间 */
  const compositionEndedAtRef = useRef(Number.NEGATIVE_INFINITY);
  /** 提示定时器 */
  const hintTimerRef = useRef<number | null>(null);
  /** 本轮是否已派发（用于成功收尾清空） */
  const pendingSendRef = useRef(false);

  /** 发送态（复用对话窗发送总线） */
  const sendState = useChatSendState({ petId, active: open });
  /** 附件与截屏 */
  const attachments = useQuickChatAttachmentCapture({
    flash: useCallback((text: string) => {
      setHint(text);
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
      hintTimerRef.current = window.setTimeout(() => {
        hintTimerRef.current = null;
        setHint('');
      }, HINT_MS);
    }, []),
    clearError: useCallback(() => setLocalError(''), []),
  });
  /** 附件清理与错误复位引用 */
  const clearAttachments = attachments.clear;

  /** 提示定时器卸载清理 */
  useEffect(
    () => () => {
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
    },
    [],
  );

  /** 打开聚焦 */
  useEffect(() => {
    if (!open) {
      setDraft('');
      setLocalError('');
      pendingSendRef.current = false;
      clearAttachments();
      return;
    }
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open, clearAttachments]);

  /** 草稿变化时自适应高度 */
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) {
      return;
    }
    input.style.height = 'auto';
    const next = Math.max(INPUT_MIN_HEIGHT, Math.min(input.scrollHeight, INPUT_MAX_HEIGHT));
    input.style.height = `${next}px`;
    setInputHeight(next);
  }, [draft]);

  /** 一轮收尾：成功清空草稿与附件并刷新列表；失败回显原因 */
  useEffect(() => {
    if (!open) {
      return;
    }
    const handleReply = (event: Event): void => {
      const detail = (event as CustomEvent<PetChatReplyDetail>).detail;
      if (!detail || detail.petId !== petId) {
        return;
      }
      if (!pendingSendRef.current) {
        return;
      }
      pendingSendRef.current = false;
      if (!detail.ok) {
        if (detail.error && detail.error !== 'busy-or-empty') {
          setLocalError(detail.error);
        }
        return;
      }
      setDraft('');
      clearAttachments();
      onSent();
    };
    window.addEventListener(PET_CHAT_REPLY_EVENT, handleReply);
    return () => window.removeEventListener(PET_CHAT_REPLY_EVENT, handleReply);
  }, [open, petId, clearAttachments, onSent]);

  /** 发送 */
  const send = useCallback(() => {
    const text = draft.trim();
    if (!text || sendState.sending) {
      return;
    }
    if (!sendState.send(text, attachments.buildPayload())) {
      setLocalError('还在说上一句呢～');
      return;
    }
    pendingSendRef.current = true;
    setLocalError('');
  }, [draft, sendState, attachments]);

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

  /** 选择图片文件（外部拖拽落到面板用） */
  const handlePickFile = useCallback(
    (file: File) => attachments.handlePickFile(file),
    [attachments],
  );

  return {
    draft,
    setDraft,
    inputRef,
    inputHeight,
    hint,
    error: sendState.sendError || attachments.error || localError,
    sending: sendState.sending,
    send,
    handleKeyDown,
    onCompositionStart,
    onCompositionEnd,
    attachments,
    handlePickFile,
  };
};
