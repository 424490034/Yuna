import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useChatAutoScrollEnabled } from '../../../../packages/ide/src/features/yuna/hooks/useChatAutoScrollEnabled';

/**
 * 距底部多少像素以内视为"在底部"/跟随粘滞区（与旧 70px 阈值口径一致）
 */
export const AT_BOTTOM_THRESHOLD_PX = 70;

/**
 * 会话切换后的即时定位最长等待（毫秒）
 * 避免异常情况下初始定位流程永久吞掉用户滚动
 */
const INITIAL_SETTLE_TIMEOUT_MS = 300;

type ChatScrollController = {
  scrollRef: (element: HTMLElement | null) => void;
  contentRef: (element: HTMLElement | null) => void;
  /**
   * 滚动到底部。用户主动触发（如"回到底部"按钮、发送消息）时传 ignoreFollowLock=true，
   * 无论用户当前是否在阅读历史都执行，并重新进入跟随态。
   */
  scrollToBottom: (options?: { ignoreFollowLock?: boolean }) => void;
  isAtBottom: boolean;
};

/**
 * 聊天滚动唯一控制器（合并 use-stick-to-bottom 库与原包装层为单套系统）
 *
 * 设计要点（根治"跳到底部/拖到底部后回弹"）：
 * - 单一 follow 状态 + 单一 ResizeObserver：内容增高时仅 follow=true 才同步钉底，
 *   杜绝库的弹簧追底动画、ignoreEscapes 滚动回写、负向 resize 重新上锁等回弹来源
 * - 跟随/释放单一判据：距底 > AT_BOTTOM_THRESHOLD_PX 即释放（阅读历史不受打扰），
 *   距底回到阈值内即恢复跟随；无弹簧动画、无方向误判
 * - 程序写入与用户滚动精确区分：程序钉底写入后 lastScrollTop 同步为钳制值，
 *   scroll 事件中 scrollTop 与之相等即为程序写入自身触发的事件，直接忽略；
 *   其余事件一律视为用户滚动并据此更新跟随态——程序写入不会误释放，
 *   用户上滚也绝不会被吞掉
 * - 仅高度增大才同步钉底（首个观察回调视为初始基线增高），负向 resize
 *  （如折叠卡片）绝不带动滚动条、也绝不重新上锁
 */
export function useChatScroll(resetKey?: string, active = false): ChatScrollController {
  const [follow, setFollow] = useState(true);
  const [isAtBottom, setIsAtBottom] = useState(true);
  // 滚动容器注册版本：容器挂载/重挂后触发初始定位 effect 重跑
  const [scrollElVersion, setScrollElVersion] = useState(0);
  // IDE 设置「会话自动滚动」偏好：关闭时不自动钉底/重锁，仅保留手动滚动到底
  const autoScrollEnabled = useChatAutoScrollEnabled();
  const autoScrollEnabledRef = useRef(true);
  useLayoutEffect(() => {
    autoScrollEnabledRef.current = autoScrollEnabled;
  }, [autoScrollEnabled]);

  const scrollElRef = useRef<HTMLElement | null>(null);
  const followRef = useRef(true);
  const activeRef = useRef(active);
  // 最近一次程序写入（已钳制）的 scrollTop，用于识别程序写入触发的 scroll 事件
  const lastProgramScrollTopRef = useRef<number | null>(null);
  const previousContentHeightRef = useRef<number | null>(null);
  // 会话切换定位流程进行中：定位写入触发的 scroll 事件不参与用户滚动判定
  const initialSettlingRef = useRef(true);
  const resizeObserverRef = useRef<ResizeObserver | null>(null);

  useLayoutEffect(() => {
    followRef.current = follow;
  }, [follow]);
  useLayoutEffect(() => {
    activeRef.current = active;
  }, [active]);

  const pinToBottom = useCallback(() => {
    const el = scrollElRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    // 内容超出视口时浏览器会钳制写入值，这里显式钳制并同步程序写入基准，
    // 使随后触发的 scroll 事件能被等值判定识别
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    if (el.scrollTop > max) el.scrollTop = max;
    lastProgramScrollTopRef.current = el.scrollTop;
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollElRef.current;
    if (!el) return;
    if (initialSettlingRef.current) return;

    const scrollTop = el.scrollTop;
    // 程序钉底写入触发的 scroll 事件：scrollTop 等于已记录的写入值，忽略
    if (lastProgramScrollTopRef.current !== null && scrollTop === lastProgramScrollTopRef.current) {
      setIsAtBottom(true);
      return;
    }
    lastProgramScrollTopRef.current = null;

    // 用户滚动：距底超出粘滞区即释放跟随，回到粘滞区内且偏好开启才恢复跟随
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= AT_BOTTOM_THRESHOLD_PX;
    if (!nearBottom) {
      if (followRef.current) setFollow(false);
    } else if (!followRef.current && autoScrollEnabledRef.current) {
      setFollow(true);
    }
    setIsAtBottom(nearBottom);
  }, []);

  const scrollRef = useCallback((element: HTMLElement | null) => {
    scrollElRef.current?.removeEventListener('scroll', handleScroll);
    scrollElRef.current = element;
    if (!element) return;
    lastProgramScrollTopRef.current = element.scrollTop;
    element.addEventListener('scroll', handleScroll, { passive: true });
    // 触发初始定位 effect 重跑（挂载或容器重建后）
    setScrollElVersion((version) => version + 1);
  }, [handleScroll]);

  const contentRef = useCallback((element: HTMLElement | null) => {
    resizeObserverRef.current?.disconnect();
    resizeObserverRef.current = null;
    if (!element) return;

    const observer = new ResizeObserver((entries) => {
      const height = entries[0]?.contentRect.height ?? 0;
      const previousHeight = previousContentHeightRef.current;
      previousContentHeightRef.current = height;

      // 仅高度增大才同步钉底（观察器首个回调视为初始基线增高，同旧实现口径）；
      // 负向 resize（内容缩小/折叠）绝不带动滚动条；
      // 偏好关闭或用户已释放（follow=false）时不自动钉底
      const shouldPin = height > (previousHeight ?? 0)
        && autoScrollEnabledRef.current && followRef.current && activeRef.current;
      if (shouldPin) pinToBottom();

      // 钉底判定后同步物理贴底状态（驱动"回到底部"按钮显隐）
      const el = scrollElRef.current;
      if (el) {
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        setIsAtBottom(distanceFromBottom <= AT_BOTTOM_THRESHOLD_PX);
      }
    });
    observer.observe(element);
    resizeObserverRef.current = observer;
  }, [pinToBottom]);

  // 会话切换（resetKey 变化）或滚动容器挂载：重置为跟随态并即时定位到底部（无动画）
  // 偏好「会话自动滚动」关闭时跳过初始定位（保持滚动位置，新会话从顶部阅读）
  useEffect(() => {
    previousContentHeightRef.current = null;
    if (!autoScrollEnabledRef.current) {
      // 无定位写入，用户 scroll 事件立即生效，不需要 settling 窗口
      initialSettlingRef.current = false;
      setFollow(false);
      lastProgramScrollTopRef.current = scrollElRef.current?.scrollTop ?? null;
      return;
    }
    initialSettlingRef.current = true;
    setFollow(true);

    const el = scrollElRef.current;
    if (!el) {
      const timeout = window.setTimeout(() => {
        initialSettlingRef.current = false;
      }, INITIAL_SETTLE_TIMEOUT_MS);
      return () => window.clearTimeout(timeout);
    }

    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      if (cancelled) return;
      pinToBottom();
      // 等定位写入的 scroll 事件派发后再恢复监听，避免定位写入被当作用户滚动
      requestAnimationFrame(() => {
        if (cancelled) return;
        setIsAtBottom(true);
        initialSettlingRef.current = false;
      });
    });
    const timeout = window.setTimeout(() => {
      initialSettlingRef.current = false;
    }, INITIAL_SETTLE_TIMEOUT_MS);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [resetKey, scrollElVersion, pinToBottom]);
  useEffect(() => {
    return () => {
      resizeObserverRef.current?.disconnect();
      resizeObserverRef.current = null;
    };
  }, []);

  const scrollToBottom = useCallback((options?: { ignoreFollowLock?: boolean }) => {
    const el = scrollElRef.current;
    if (!el) return;
    if (!options?.ignoreFollowLock && !followRef.current) return;
    initialSettlingRef.current = false;
    setFollow(true);
    pinToBottom();
  }, [pinToBottom]);

  return { scrollRef, contentRef, scrollToBottom, isAtBottom };
}
