import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useStickToBottom } from 'use-stick-to-bottom';

/**
 * 逃逸锁定偏移量（像素）
 * 当用户手动向上滚动超过此距离时，自动滚动锁定将被释放
 */
export const ESCAPE_FROM_LOCK_OFFSET_PX = 70;

/**
 * useStickToBottom 增强包装
 * - 确保初始滚动无可见动画
 * - AI 活跃时（active=true），每次布局变化都将滚动条即时固定到底部
 * - 用户手动上滚后自动释放固定，不干扰阅读历史记录
 *
 * @param resetKey - 当此 key 变化时，滚动位置将即时重置到底部（通常为会话 ID）
 * @param active   - 当为 true（如 AI run 流式输出中），滚动条在每次布局变化时立即固定到底部
 */
export function useStickToBottomInstant(resetKey?: string, active = false) {
  const lastKeyRef = useRef(resetKey);
  const hasInitializedRef = useRef(false);

  const result = useStickToBottom({
    initial: 'instant',
    resize: 'instant',
  });

  const { scrollRef, contentRef } = result;

  // 将最新状态保存在 ref 中，避免 ResizeObserver 回调在每次渲染时重建
  // 使用 useLayoutEffect 确保在 ResizeObserver 回调读取 ref 之前完成同步更新，
  // 避免 paint 后才生效导致首帧 scroll 计算使用过期值（fix chat follow-up auto-scroll, PR #1177）
  const activeRef = useRef(active);
  useLayoutEffect(() => {
    activeRef.current = active;
  }, [active]);

  /**
   * 即时将滚动条固定到底部
   * 仅在 AI 活跃且用户未手动上滚超过 ESCAPE_FROM_LOCK_OFFSET_PX 时生效
   */
  const pinToBottom = useCallback(() => {
    const scrollElement = scrollRef.current;
    if (!scrollElement) return;
    if (!activeRef.current) return;

    // 计算距离底部的像素距离
    const distanceFromBottom =
      scrollElement.scrollHeight - scrollElement.scrollTop - scrollElement.clientHeight;
    // 如果用户手动向上滚动超过阈值，则逃逸锁定，不再自动固定
    if (distanceFromBottom > ESCAPE_FROM_LOCK_OFFSET_PX) return;

    scrollElement.scrollTop = scrollElement.scrollHeight;
  }, [scrollRef]);

  /**
   * 合并库的 contentRef 与 ResizeObserver
   * 使每次布局变化（增长和缩小）都能触发即时固定
   */
  const pinObserverRef = useRef<ResizeObserver | null>(null);
  const combinedContentRef = useCallback(
    (element: HTMLElement | null) => {
      contentRef(element);

      pinObserverRef.current?.disconnect();
      pinObserverRef.current = null;

      if (!element) return;

      const observer = new ResizeObserver(() => {
        pinToBottom();
        // 后置帧确保库自身的滚动先完成，使即时固定获得最终位置
        requestAnimationFrame(() => pinToBottom());
      });
      observer.observe(element);
      pinObserverRef.current = observer;
    },
    [contentRef, pinToBottom],
  );

  // 组件卸载时断开 ResizeObserver
  useEffect(() => {
    return () => {
      pinObserverRef.current?.disconnect();
      pinObserverRef.current = null;
    };
  }, []);

  // 当 key 变化时重置初始化状态
  useEffect(() => {
    if (resetKey !== lastKeyRef.current) {
      hasInitializedRef.current = false;
      lastKeyRef.current = resetKey;
    }
  }, [resetKey]);

  // 挂载时或 key 变化时即时滚动到底部
  useEffect(() => {
    if (hasInitializedRef.current) return;

    const scrollElement = scrollRef.current;
    if (!scrollElement) return;

    // 隐藏 → 滚动 → 显示 模式避免可见动画
    scrollElement.style.visibility = 'hidden';

    // 双重 RAF 确保内容已渲染
    const frame1 = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        scrollElement.scrollTop = scrollElement.scrollHeight;

        // 小延时确保滚动已生效
        setTimeout(() => {
          scrollElement.style.visibility = '';
          hasInitializedRef.current = true;
        }, 0);
      });
    });

    return () => cancelAnimationFrame(frame1);
  }, [scrollRef, resetKey]);

  return { ...result, contentRef: combinedContentRef };
}
