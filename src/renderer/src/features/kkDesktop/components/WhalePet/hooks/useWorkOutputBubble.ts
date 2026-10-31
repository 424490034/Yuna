import { useCallback, useEffect, useRef, useState } from 'react';

/** 每 tick 打出的字符数 */
const CHARS_PER_TICK = 2;
/** 打字机 tick 间隔（毫秒） */
const TICK_INTERVAL_MS = 40;
/** 气泡显示字符封顶（超出取尾部） */
const MAX_DISPLAY_CHARS = 120;

/** 打字机气泡 hook 入参 */
export type WorkOutputBubbleOptions = {
  /** 是否启用（settings.workOutputBubble 且处于工作态） */
  enabled: boolean;
  /** 文本已全部打完后的自动清空延迟（毫秒） */
  clearDelayMs?: number;
};

/** 打字机气泡 hook 返回值 */
export type WorkOutputBubbleState = {
  /** 当前展示文本（打字进行中或已完成） */
  displayText: string;
  /** 打字机是否进行中 */
  isTyping: boolean;
  /** 喂入新文本（刷新则重置打字机） */
  pushText: (text: string) => void;
  /** 停止打字并清空（收工/离场调用） */
  stop: () => void;
};

/** 工作输出打字机气泡（逐字显示最近 assistant 输出尾部） */
export const useWorkOutputBubble = (
  options: WorkOutputBubbleOptions,
): WorkOutputBubbleState => {
  /** 是否启用 */
  const { enabled } = options;
  /** 当前展示文本 */
  const [displayText, setDisplayText] = useState('');
  /** 打字机是否进行中 */
  const [isTyping, setIsTyping] = useState(false);
  /** 目标全文引用（定时器闭包读取免重挂载） */
  const fullTextRef = useRef('');
  /** 已打出字符数引用 */
  const typedCountRef = useRef(0);
  /** 打字定时器引用 */
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** 完成后清空定时器引用 */
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** 停止打字定时器 */
  const clearTypingTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  /** 停止完成清空定时器 */
  const clearClearTimer = useCallback(() => {
    if (clearTimerRef.current) {
      clearTimeout(clearTimerRef.current);
      clearTimerRef.current = null;
    }
  }, []);

  /** 停止打字并清空展示 */
  const stop = useCallback(() => {
    clearTypingTimer();
    clearClearTimer();
    typedCountRef.current = 0;
    fullTextRef.current = '';
    setIsTyping(false);
    setDisplayText('');
  }, [clearClearTimer, clearTypingTimer]);

  /** 喂入新文本（文本变化即重置打字机从头打出） */
  const pushText = useCallback(
    (text: string) => {
      if (!enabled || !text) {
        return;
      }
      clearTypingTimer();
      clearClearTimer();
      // info 显示封顶：超长取尾部
      const next = text.length > MAX_DISPLAY_CHARS ? text.slice(-MAX_DISPLAY_CHARS) : text;
      fullTextRef.current = next;
      typedCountRef.current = 0;
      setIsTyping(true);
      setDisplayText('');
      timerRef.current = setInterval(() => {
        const full = fullTextRef.current;
        typedCountRef.current = Math.min(
          typedCountRef.current + CHARS_PER_TICK,
          full.length,
        );
        setDisplayText(full.slice(0, typedCountRef.current));
        if (typedCountRef.current >= full.length) {
          clearTypingTimer();
          setIsTyping(false);
          // info 打完后延迟清空（等待期间新文本可随时重置）
          clearTimerRef.current = setTimeout(() => {
            setDisplayText('');
          }, options.clearDelayMs ?? 4000);
        }
      }, TICK_INTERVAL_MS);
    },
    [clearClearTimer, clearTypingTimer, enabled, options.clearDelayMs],
  );

  /** 卸载清理定时器 */
  useEffect(() => {
    return () => {
      clearTypingTimer();
      clearClearTimer();
    };
  }, [clearClearTimer, clearTypingTimer]);

  /** 未启用时停掉进行中的打字 */
  useEffect(() => {
    if (!enabled) {
      stop();
    }
  }, [enabled, stop]);

  return { displayText, isTyping, pushText, stop };
};
