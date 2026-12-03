/**
 * useChatSendState — 对话窗发送态（发送中标记 + 本轮收尾回显 + 总线派发）。
 *
 * 只派发 PET_CHAT_SEND_EVENT，不调用对话内核：一轮执行与气泡/动作/念出统一由既有监听方负责。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PetChatAttachment } from '../../WhalePet/hooks/petChatModel';
import {
  PET_CHAT_REPLY_EVENT,
  PET_CHAT_SEND_EVENT,
  type PetChatReplyDetail,
  type PetChatSendDetail,
} from '../../WhalePet/petMenuModel';

/** 忙态提示（与对话入口同文案） */
const BUSY_HINT = '还在说上一句呢～';

/** 本轮回复超时（ms；监听方丢事件时解除 loading，避免输入框永久禁用） */
const REPLY_TIMEOUT_MS = 60_000;

/** hook 入参 */
export interface ChatSendStateOptions {
  /** 实例 id */
  petId: string;
  /** 是否打开（关闭后不再监听收尾事件） */
  active: boolean;
}

/** hook 返回值 */
export interface ChatSendStateController {
  /** 是否发送中 */
  sending: boolean;
  /** 本轮失败原因（空串=无；忙态给轻提示） */
  sendError: string;
  /** 派发一轮发送（附件可选；返回是否真正派发，忙态返回 false） */
  send: (text: string, attachment?: PetChatAttachment) => boolean;
}

/** 对话窗发送态 */
export const useChatSendState = (options: ChatSendStateOptions): ChatSendStateController => {
  const { petId, active } = options;
  /** 发送中（渲染态） */
  const [sending, setSending] = useState(false);
  /** 本轮失败原因 */
  const [sendError, setSendError] = useState('');
  /** 发送中引用（防重复派发与收尾判定） */
  const sendingRef = useRef(false);
  /** 回复超时定时器 */
  const replyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 清理回复超时定时器 */
  const clearReplyTimer = useCallback(() => {
    if (replyTimerRef.current !== null) {
      clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
  }, []);

  /** 本轮收尾：解除发送中并回显失败原因 */
  useEffect(() => {
    if (!active) {
      return;
    }
    const handleReply = (event: Event): void => {
      /** 收尾负载 */
      const detail = (event as CustomEvent<PetChatReplyDetail>).detail;
      if (detail?.petId && detail.petId !== petId) {
        return;
      }
      clearReplyTimer();
      sendingRef.current = false;
      setSending(false);
      if (detail?.ok) {
        setSendError('');
        return;
      }
      setSendError(detail?.error === 'busy-or-empty' ? BUSY_HINT : detail?.error ?? '发送失败');
    };
    window.addEventListener(PET_CHAT_REPLY_EVENT, handleReply);
    return () => {
      window.removeEventListener(PET_CHAT_REPLY_EVENT, handleReply);
    };
  }, [active, petId, clearReplyTimer]);

  /** 关闭窗口时复位发送态（下次打开不残留 loading） */
  useEffect(() => {
    if (active) {
      return;
    }
    clearReplyTimer();
    sendingRef.current = false;
    setSending(false);
    setSendError('');
  }, [active, clearReplyTimer]);

  /** 卸载清理超时定时器 */
  useEffect(() => clearReplyTimer, [clearReplyTimer]);

  /** 派发一轮发送（失败回显走收尾事件） */
  const send = useCallback(
    (text: string, attachment?: PetChatAttachment) => {
      if (sendingRef.current) {
        return false;
      }
      sendingRef.current = true;
      setSending(true);
      setSendError('');
      clearReplyTimer();
      replyTimerRef.current = setTimeout(() => {
        replyTimerRef.current = null;
        sendingRef.current = false;
        setSending(false);
        setSendError('回复超时，请重试');
      }, REPLY_TIMEOUT_MS);
      /** 发送负载 */
      const detail: PetChatSendDetail = { petId, text, ...(attachment ? { attachment } : {}) };
      window.dispatchEvent(new CustomEvent<PetChatSendDetail>(PET_CHAT_SEND_EVENT, { detail }));
      return true;
    },
    [petId, clearReplyTimer],
  );

  return { sending, sendError, send };
};
