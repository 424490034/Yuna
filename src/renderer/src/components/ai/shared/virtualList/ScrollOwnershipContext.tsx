/**
 * 滚动所有权上下文 - 标识由消息列表运行时拥有稳定性的 DOM 滚动容器
 *
 * 在虚拟列表内部,chatVirtualizerRuntime 是唯一的 scrollTop 写入者:
 * 当它驱动(顶钉、底部跟随、平滑滚动)时自行保持视图一致;
 * 一旦用户接管(在滚动容器内的任何指针/键盘交互),它会在每次布局变化时
 * 集中冻结视口。无论哪种情况,消息块都绝不能写入同一个滚动容器的 scrollTop -
 * 同一帧内出现第二个写入者正是过去抖动的根源。
 *
 * React 上下文可以跨越 portal 和嵌套滚动容器,因此仅凭 Provider 的存在
 * 不能确立 DOM 所有权。消息块在让位给运行时之前,会将自己的最近真实滚动父级
 * 与 scrollContainerRef 进行比较。
 *
 * 改造说明:原实现使用 React 19 的 use() API 读取上下文,
 * 此处改为 React 18 的 useContext() 兼容写法。
 */

import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState
} from 'react';

/** 滚动所有权上下文的值结构 */
interface ScrollOwnership {
  /** 运行时拥有的滚动容器 ref */
  scrollContainerRef: RefObject<HTMLElement | null>;
  /** 请求恢复底部跟随的回调 */
  requestFollowRecovery: () => void;
}

/** 滚动视口几何信息的值结构 */
interface ScrollViewportGeometry {
  /** 底部内边距 */
  bottomInset: number;
  /** 滚动容器 ref */
  scrollContainerRef: RefObject<HTMLElement | null>;
}

/** 滚动视口最大高度选项 */
interface ScrollViewportMaxHeightOptions {
  /** 底部间距 */
  bottomGap?: number;
  /** 是否启用 */
  enabled: boolean;
  /** 视口比例上限 */
  maxViewportRatio?: number;
  /** 最小高度 */
  minHeight?: number;
}

/** 滚动所有权上下文 */
const ScrollOwnershipContext = createContext<ScrollOwnership | null>(null);
/** 滚动视口几何上下文 */
const ScrollViewportGeometryContext = createContext<ScrollViewportGeometry | null>(null);
/** 空操作函数 */
const NOOP = (): void => {};

/** 滚动所有权 Provider 的 Props */
interface ScrollOwnershipProviderProps {
  /** 子节点 */
  children: ReactNode;
  /** 滚动容器 ref */
  scrollContainerRef: RefObject<HTMLElement | null>;
  /** 请求恢复底部跟随的回调 */
  requestFollowRecovery?: () => void;
  /** 视口底部内边距 */
  viewportBottomInset?: number;
}

/**
 * 滚动所有权 Provider 组件
 * 提供滚动容器引用和恢复跟随回调给后代组件
 */
export const ScrollOwnershipProvider = ({
  children,
  scrollContainerRef,
  requestFollowRecovery = NOOP,
  viewportBottomInset = 0
}: ScrollOwnershipProviderProps) => {
  /** 所有权上下文值 */
  const value = useMemo(
    () => ({ requestFollowRecovery, scrollContainerRef }),
    [requestFollowRecovery, scrollContainerRef]
  );
  /** 视口几何上下文值 */
  const viewportGeometry = useMemo(
    () => ({ bottomInset: Math.max(0, viewportBottomInset), scrollContainerRef }),
    [scrollContainerRef, viewportBottomInset]
  );
  return (
    <ScrollOwnershipContext.Provider value={value}>
      <ScrollViewportGeometryContext.Provider value={viewportGeometry}>
        {children}
      </ScrollViewportGeometryContext.Provider>
    </ScrollOwnershipContext.Provider>
  );
};

/**
 * 查找最近的可滚动祖先元素(overflow-y 为 auto/scroll 且内容可滚动)
 * @param element 起始元素
 * @returns 最近的可滚动祖先,或 null
 */
export function findScrollParent(element: HTMLElement | null): HTMLElement | null {
  /** 从父元素开始向上遍历 */
  let node = element?.parentElement ?? null;
  while (node) {
    /** 获取 overflow-y 样式 */
    const overflowY = getComputedStyle(node).overflowY;
    // 可滚动且有溢出内容时返回
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

/** useIsScrollRuntimeManaged 返回的函数类型 */
type IsScrollRuntimeManaged = (scrollContainer: HTMLElement | null) => boolean;

/**
 * 获取判断运行时是否管理指定 DOM 滚动容器的函数
 * @returns 判断函数,传入滚动容器返回是否被运行时管理
 */
export function useIsScrollRuntimeManaged(): IsScrollRuntimeManaged {
  /** 读取滚动所有权上下文 */
  const ownership = useContext(ScrollOwnershipContext);
  return useCallback(
    (scrollContainer) => scrollContainer !== null && scrollContainer === ownership?.scrollContainerRef.current,
    [ownership]
  );
}

/** useRequestScrollFollowRecovery 返回的函数类型 */
type RequestScrollFollowRecovery = () => void;

/**
 * 获取请求运行时恢复底部跟随的函数
 * @param anchorRef 可选的锚点 ref,用于校验元素是否在滚动容器内
 * @returns 请求恢复跟随的函数
 */
export function useRequestScrollFollowRecovery(
  anchorRef?: RefObject<HTMLElement | null>
): RequestScrollFollowRecovery {
  /** 读取滚动所有权上下文 */
  const ownership = useContext(ScrollOwnershipContext);
  return useCallback(() => {
    if (!ownership) return;
    // 有锚点时校验元素是否在滚动容器内
    if (anchorRef) {
      const scrollContainer = ownership.scrollContainerRef.current;
      if (!anchorRef.current || !scrollContainer?.contains(anchorRef.current)) return;
    }
    ownership.requestFollowRecovery();
  }, [anchorRef, ownership]);
}

/**
 * 测量折叠触发器在受管理视口内的垂直可用空间
 * 结果受视口比例上限约束,仅在外部视口、触发器几何或底部内边距变化时更新
 * @param triggerRef 折叠触发器 ref
 * @param options 最大高度选项
 * @returns 最大高度值,或 null(不可用时)
 */
export function useScrollViewportMaxHeight(
  triggerRef: RefObject<HTMLElement | null>,
  { bottomGap = 0, enabled, maxViewportRatio = 1, minHeight = 0 }: ScrollViewportMaxHeightOptions
): number | null {
  /** 读取视口几何上下文 */
  const geometry = useContext(ScrollViewportGeometryContext);
  /** 最大高度状态 */
  const [maxHeight, setMaxHeight] = useState<number | null>(null);
  /** 底部内边距 */
  const bottomInset = geometry?.bottomInset ?? 0;
  /** 滚动容器 ref */
  const scrollContainerRef = geometry?.scrollContainerRef ?? null;

  useLayoutEffect(() => {
    if (!enabled) return;

    /** 更新最大高度 */
    const updateMaxHeight = () => {
      const trigger = triggerRef.current;
      const scrollContainer = scrollContainerRef?.current;
      // 触发器或滚动容器不存在时清除
      if (!trigger || !scrollContainer?.contains(trigger)) {
        setMaxHeight((current) => (current === null ? current : null));
        return;
      }

      // 触发器的最近滚动父级不是运行时容器时清除
      const nearestScrollParent = findScrollParent(trigger);
      if (nearestScrollParent && nearestScrollParent !== scrollContainer) {
        setMaxHeight((current) => (current === null ? current : null));
        return;
      }

      // 计算视口比例限制
      const ratio = Math.min(1, Math.max(0, maxViewportRatio));
      const usableViewportHeight = Math.max(0, scrollContainer.clientHeight - bottomInset);
      const ratioLimit = Math.floor(usableViewportHeight * ratio);
      if (ratioLimit <= 0) {
        setMaxHeight((current) => (current === null ? current : null));
        return;
      }

      // 计算可用高度
      const scrollContainerRect = scrollContainer.getBoundingClientRect();
      const triggerRect = trigger.getBoundingClientRect();
      const availableHeight = Math.floor(
        scrollContainerRect.bottom - bottomInset - triggerRect.bottom - Math.max(0, bottomGap)
      );
      const minimumHeight = Math.min(ratioLimit, Math.max(0, minHeight));
      const nextMaxHeight = Math.max(minimumHeight, Math.min(ratioLimit, Math.max(0, availableHeight)));
      setMaxHeight((current) => (current === nextMaxHeight ? current : nextMaxHeight));
    };

    updateMaxHeight();

    // 使用 ResizeObserver 监听尺寸变化，rAF + setTimeout 双层防御避免 loop
    if (typeof ResizeObserver !== 'undefined') {
      let rafId = 0;
      let timeoutId = 0;
      const observer = new ResizeObserver(() => {
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (timeoutId) clearTimeout(timeoutId);
          timeoutId = window.setTimeout(() => {
            timeoutId = 0;
            updateMaxHeight();
          }, 0);
        });
      });
      const scrollContainer = scrollContainerRef?.current;
      const trigger = triggerRef.current;
      if (scrollContainer) observer.observe(scrollContainer);
      if (trigger) observer.observe(trigger);
      return () => {
        if (rafId) cancelAnimationFrame(rafId);
        if (timeoutId) clearTimeout(timeoutId);
        observer.disconnect();
      };
    }

    // 回退到 resize 事件
    const ownerWindow = scrollContainerRef?.current?.ownerDocument.defaultView;
    ownerWindow?.addEventListener('resize', updateMaxHeight);
    return () => ownerWindow?.removeEventListener('resize', updateMaxHeight);
  }, [bottomGap, bottomInset, enabled, maxViewportRatio, minHeight, scrollContainerRef, triggerRef]);

  return maxHeight;
}