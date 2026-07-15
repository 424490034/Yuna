// info 占位状态自动转换 hook
// info 流式开始时：connecting -> 2秒后 -> thinking
// info 有内容或非流式时返回 null（不显示占位）

import { useEffect, useRef, useState } from 'react';
import type { PlaceholderStatus } from './XPlaceholderBlock.types';

/** connecting 到 thinking 的转换延迟（毫秒） */
const CONNECTING_TO_THINKING_DELAY = 2000;

/**
 * 占位状态自动转换 hook
 * @param isStreaming 是否正在流式输出
 * @param hasContent 是否已有内容（首 token 到达）
 * @returns 当前占位状态，null 表示不显示占位
 */
export function usePlaceholderStatus(
  isStreaming: boolean,
  hasContent: boolean,
): PlaceholderStatus | null {
  // info 当前占位状态
  const [status, setStatus] = useState<PlaceholderStatus | null>(
    isStreaming && !hasContent ? 'connecting' : null,
  );
  // info 流式开始时间戳
  const startTimeRef = useRef<number | null>(null);
  // info 转换定时器引用
  const transitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // info 非流式或有内容时，不显示占位
    if (!isStreaming || hasContent) {
      setStatus(null);
      startTimeRef.current = null;
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }
      return;
    }

    // info 流式开始且无内容 - 进入 connecting 状态
    if (status === null) {
      setStatus('connecting');
    }

    // info 记录开始时间
    if (startTimeRef.current === null) {
      startTimeRef.current = Date.now();
    }

    // info 设置 connecting -> thinking 的转换定时器
    if (status === 'connecting') {
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
      }
      transitionTimerRef.current = setTimeout(() => {
        setStatus('thinking');
        transitionTimerRef.current = null;
      }, CONNECTING_TO_THINKING_DELAY);
    }

    // info 清理定时器
    return () => {
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }
    };
  }, [isStreaming, hasContent, status]);

  return status;
}
