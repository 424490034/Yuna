/**
 * 消息虚拟列表的聊天行为运行时(编排器)
 *
 * 组合四个专注的 hook:
 *
 *   - useAtBottomTracker - 纯底部状态机封装
 *   - useAutoStickToBottom - 在底部时自动跟随流式输出
 *   - useScrollAnchor - 通过在 virtua 数据数组末尾追加间隔项,
 *     将列表项固定到视口顶部(virtua 的测量 + scrollToIndex 处理偏移,而非我们)
 *   - useSmoothScrollAnimation - RAF 平滑滚动 + 滚轮取消
 *
 * 任意时刻只有一个驱动者拥有 scrollTop(scrollDriverRef):
 *
 *   - 'runtime' - 上述 hook 驱动:将新用户消息钉到顶部、
 *     跟随流式底部、执行平滑滚动
 *   - 'user' - 用户接管(通过 takeUserControl 在滚动容器内的任何
 *     指针/键盘交互,或向上滚动离开)。运行时写入者闲置,
 *     视口冻结在用户持有的位置:每次观测到的布局变化都会
 *     相对冻结锚点重新断言 scrollTop,因此流式增长、块切换
 *     和异步渲染都无法移动用户正在阅读或瞄准的内容
 *
 * 当用户回到有效底部、在显式滚动命令(滚动到底部/顶部/按键)时,
 * 以及在对话轮次边界时,滚轮交还给运行时
 *
 * 注:本文件超长因编排逻辑内聚要求,保持原样
 */

import {
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { VListHandle } from 'virtua';

import {
  getEffectiveScrollSize,
  getRealBottom,
  isMoreThanOneViewportFromBottom,
} from './scrollGeometry';
import { useAtBottomTracker } from './useAtBottomTracker';
import { useAutoStickToBottom } from './useAutoStickToBottom';
import { useScrollAnchor } from './useScrollAnchor';
import { useScrollPositionMemory } from './useScrollPositionMemory';
import { useSmoothScrollAnimation } from './useSmoothScrollAnimation';

// ---- 全局 ResizeObserver 补丁: 避免 virtua 内部 ResizeObserver 触发 loop 警告 ----
// virtua 的 Virtualizer 内部使用 ResizeObserver 测量列表项尺寸。
// 当消息气泡内容变化(流式输出)时,尺寸变化触发 ResizeObserver 回调,
// 进而触发 re-render 导致另一轮尺寸变化,浏览器检测到循环后抛出
// "ResizeObserver loop completed with undelivered notifications" 警告。
// 此补丁将所有 ResizeObserver 回调推迟到 rAF + setTimeout 执行,
// 打破同步布局写入链,消除该警告。此警告无害,但会干扰开发者体验。
(() => {
  if (typeof ResizeObserver === 'undefined' || typeof window === 'undefined')
    return;
  const OriginalRO = window.ResizeObserver;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).ResizeObserver = class PatchedResizeObserver extends (
    OriginalRO
  ) {
    constructor(callback: ResizeObserverCallback) {
      super((entries: ResizeObserverEntry[], observer: ResizeObserver) => {
        requestAnimationFrame(() => {
          window.setTimeout(() => {
            callback(entries, observer);
          }, 0);
        });
      });
    }
  };
})();

/** 消息虚拟列表的命令式句柄 */
export interface MessageVirtualListHandle {
  /** 滚动到底部 */
  scrollToBottom(behavior?: ScrollBehavior): void;
  /** 滚动到顶部 */
  scrollToTop(behavior?: ScrollBehavior): void;
  /** 滚动到指定 key 的消息 */
  scrollToKey(key: string, align?: 'start' | 'center' | 'end'): void;
  /** 平滑滚动元素顶部到视口顶部,然后冻结视口于其上 */
  scrollToElement(element: HTMLElement): void;
  /** 查询当前是否在底部 */
  isAtBottom(): boolean;
  /** 获取滚动 DOM 元素 */
  getScrollElement(): HTMLElement | null;
}

/** 聊天虚拟列表运行时的配置选项 */
export interface ChatVirtualizerRuntimeOptions<T> {
  /** 数据项数组(时间顺序,最旧在前) */
  items: T[];
  /** 获取数据项的稳定唯一 key */
  getItemKey(item: T, index: number): string;
  /** 渲染单个数据项 */
  renderItem(item: T, index: number): ReactNode;
  /** 到达顶部时的回调 */
  onReachTop?(): void;
  /** 是否还有更旧的数据可加载 */
  hasMoreTop: boolean;
  /** 命令式 API 的 ref */
  handleRef?: Ref<MessageVirtualListHandle>;
  /** 到达顶部的过扫描项数 */
  topReachOverscanItems: number;
  /** 虚拟化器之前的真实内容,作为 virtua 的 startMargin 传入 */
  topPadding?: number;
  /** 调用方希望滚动到视口顶部的消息 key(通常是发送后的最新用户消息) */
  scrollToTopKey?: string;
  /** 主题 id,用于跨重新挂载记忆和恢复滚动位置 */
  topicId?: string;
  /** 最后一条消息下方预留的内边距 */
  bottomPadding: number;
  /** 在助手响应仍在增长时保持顶钉用户消息稳定 */
  preserveScrollAnchor?: boolean;
  /** 必须在虚拟化中存活的稳定项 key(拥有活跃 UI 状态时) */
  keepMountedKeys?: readonly string[];
}

/** 滚动容器事件处理器集合 */
interface ScrollerEventHandlers {
  /** 滚轮事件处理 */
  onWheel(event: WheelEvent): void;
  /** virtua 的 onScroll(offset) 回调 */
  onScroll(offset: number): void;
  /** 滚动结束回调 */
  onScrollEnd(): void;
}

/**
 * 运行时包装后的数据项类型
 * 间隔项透明追加到数据数组末尾,供滚动锚点使用
 */
export type WrappedItem<T> =
  | { kind: 'data'; key: string; value: T; originalIndex: number }
  | { kind: 'spacer'; key: '__anchor_spacer__'; height: number };

/** 视口冻结锚点 */
interface FreezeAnchor {
  /** 稳定的虚拟项标识,在头部插入后解析回当前索引 */
  itemKey: string;
  /** 项内像素位置,DOM 锚点被替换时使用 */
  offsetInItem: number;
  /** 可见的语义元素(点击的控件/视口顶部元素),可用时 */
  element: HTMLElement | null;
  /** 捕获时元素顶部相对滚动视口的位置 */
  elementViewportTop: number | null;
}

/** 聊天虚拟列表运行时的对外 API */
export interface ChatVirtualizerRuntime<T> {
  /** 滚动容器 ref */
  scrollerRef: RefObject<HTMLDivElement | null>;
  /** 内容容器 ref */
  contentRef: RefObject<HTMLDivElement | null>;
  /** 冻结时临时底部间隙的 ref */
  freezeSpacerRef: RefObject<HTMLDivElement | null>;
  /** virtua 的 VListHandle ref */
  vlistHandleRef: RefObject<VListHandle | null>;
  /** 包装后的数据项数组 */
  wrappedItems: WrappedItem<T>[];
  /** 包装项的 getItemKey 函数 */
  wrappedGetItemKey(item: WrappedItem<T>, index: number): string;
  /** 包装项的渲染函数(间隔项渲染为空 div) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  wrappedRenderItem(item: WrappedItem<T>, index: number): ReactElement<any>;
  /** 仅在插入了更旧项的渲染中为 true */
  shift: boolean;
  /** 需要保持挂载的索引列表 */
  keepMounted: readonly number[];
  /** 滚动容器事件处理器 */
  scrollerProps: ScrollerEventHandlers;
  /** 是否显示滚动到底部按钮 */
  isScrollToBottomButtonVisible: boolean;
  /** 用户直接交互时移交控制权 */
  takeUserControl(preferredAnchor?: Element | null): void;
  /** 本地折叠收起后在真实底部时恢复运行时所有权 */
  releaseUserControlIfAtBottomAfterLayout(): void;
  /** 滚动到底部 */
  scrollToBottom(behavior?: ScrollBehavior): void;
  /** 标记真实用户滚动输入刚发生 */
  markUserInput(): void;
}

/** 滚轮防抖间隔(毫秒) */
const SCROLL_WHEEL_DEBOUNCE_MS = 100;
// 程序化底部跟随期间,滚动事件在视口追赶时触发。
// 小幅负增量是噪声(触控板惯性、亚像素舍入、虚拟化重测量),
// 只有超过此像素值的向上移动才算用户接管
/** 滚动接管阈值(像素) */
const SCROLL_TAKEOVER_THRESHOLD_PX = 6;
// 真实滚动意图信号(滚轮、指针拖拽、滚动键)在其首次滚动事件
// 到达此时间窗口内时播种手势。一旦播种,手势保持活跃直到 onScrollEnd,
// 因此触控板惯性和滚动条拖拽不会被计时器截断
/** 用户滚动输入窗口(毫秒) */
const USER_SCROLL_INPUT_WINDOW_MS = 250;
// 用户持有视口冻结时,布局变化使 scrollTop 漂移超过此值则回弹到冻结锚点。
// 保持在亚像素/舍入噪声之上,避免已稳定的视口反复抖动
/** 冻结重新断言容差(像素) */
const FREEZE_REASSERT_TOLERANCE_PX = 2;
/** 冻结语义锚点选择器 */
const FREEZE_SEMANTIC_ANCHOR_SELECTOR =
  'button,[role="button"],a,input,textarea,select,h1,h2,h3,h4,h5,h6,.block-wrapper,[data-message-id],p,pre,li,table';

/**
 * 聊天虚拟列表运行时 hook
 * 组合底部追踪、自动贴底、滚动锚点、平滑滚动四个子 hook
 */
export function useChatVirtualizerRuntime<T>({
  items,
  getItemKey,
  renderItem,
  onReachTop,
  hasMoreTop,
  handleRef,
  topReachOverscanItems,
  topPadding = 0,
  scrollToTopKey,
  topicId,
  bottomPadding,
  preserveScrollAnchor = false,
  keepMountedKeys = [],
}: ChatVirtualizerRuntimeOptions<T>): ChatVirtualizerRuntime<T> {
  /** 滚动容器 ref */
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  /** 内容容器 ref */
  const contentRef = useRef<HTMLDivElement | null>(null);
  /** 冻结间隔 ref */
  const freezeSpacerRef = useRef<HTMLDivElement | null>(null);
  /** virtua 句柄 ref */
  const vlistHandleRef = useRef<VListHandle | null>(null);
  /** 平滑滚动控制器 */
  const smoothScroll = useSmoothScrollAnimation(scrollerRef);
  /** 滚动到底部按钮可见性状态 */
  const [isScrollToBottomButtonVisible, setIsScrollToBottomButtonVisible] =
    useState(false);
  /** 按钮可见性 ref(避免频繁 setState) */
  const isScrollToBottomButtonVisibleRef = useRef(false);

  /** 底部状态追踪器 */
  const atBottom = useAtBottomTracker();
  /** 保持滚动锚点的 ref */
  const preserveScrollAnchorRef = useRef(preserveScrollAnchor);
  preserveScrollAnchorRef.current = preserveScrollAnchor;
  // 当前谁驱动 scrollTop。'runtime':顶钉、底部跟随和平滑滚动写入它。
  // 'user':用户接管(消息区域的任何直接交互,或向上滚动离开) -
  // 运行时写入者闲置,视口改为对布局变化冻结(见下方的冻结锚点)。
  // 在任何释放的准备间隔被消耗后的首次流式增长、显式滚动到底部、
  // 以及轮次边界时交还给 'runtime'
  /** 滚动驱动者标识 */
  const scrollDriverRef = useRef<'runtime' | 'user'>('runtime');
  // 返回有效底部时若仍有释放的准备间隔,记录跟随意图但不启动第二个 scrollTop 写入者。
  // 冻结视口保持所有权直到自然内容消耗间隔;ResizeObserver 随后执行一次显式交接
  /** 间隔消耗后恢复跟随的标志 */
  const resumeFollowAfterSpacerRef = useRef(false);
  // 治理从顶钉移交给底部追踪器后置为 true(当前流式轮次) -
  // 回复溢出视口所以钉释放(下方的 ResizeObserver 交接),
  // 或用户滚动/被带到钉之外。一旦设置,preserveScrollAnchor 不再抑制底部跟随,
  // 因此到达底部会重新启用自动贴底。在每个轮次开始时重置
  /** 轮次已移交标志 */
  const turnHandedOffRef = useRef(false);
  // 用户驱动时的视口冻结锚点。稳定的项标识在历史头部插入后存活;
  // 可见的 DOM 元素在一个大 MessageGroup 内的重排中保持位置。
  // 项相对偏移是该元素被替换或虚拟化时的回退
  /** 冻结锚点 ref */
  const freezeAnchorRef = useRef<FreezeAnchor | null>(null);
  // 临时底部间隙在折叠或延迟渲染使内容变短时保持旧的滚动范围可用
  /** 冻结间隔高度 ref */
  const freezeSpacerHeightRef = useRef(0);
  /** 冻结基准 scrollHeight ref */
  const freezeBaselineScrollHeightRef = useRef<number | null>(null);
  // 时间戳仅启动真正的滚动手势。手势本身保持活跃直到 scrollend,
  // 覆盖触控板惯性和滚动条拖拽
  /** 上次用户输入时间戳 */
  const lastUserInputAtRef = useRef(0);
  /** 上次用户输入方向 */
  const lastUserInputDirectionRef = useRef<'up' | 'down' | 'none'>('none');
  /** 用户滚动手势进行中标志 */
  const userScrollGestureRef = useRef(false);
  /** 阅读导航进行中标志 */
  const readNavigationActiveRef = useRef(false);
  /** 标记用户输入 */
  const markUserInput = useCallback(() => {
    lastUserInputAtRef.current = performance.now();
    lastUserInputDirectionRef.current = 'none';
  }, []);
  /** 数据项 ref */
  const itemsRef = useRef(items);
  itemsRef.current = items;
  /** getItemKey ref */
  const getItemKeyRef = useRef(getItemKey);
  getItemKeyRef.current = getItemKey;
  /** renderItem ref */
  const renderItemRef = useRef(renderItem);
  renderItemRef.current = renderItem;
  /** 按 key 查找数据索引 */
  const findDataIndexByKey = useCallback((key: string): number => {
    const list = itemsRef.current;
    const get = getItemKeyRef.current;
    for (let i = 0; i < list.length; i++) {
      if (get(list[i], i) === key) return i;
    }
    return -1;
  }, []);
  /** 按索引获取数据 key */
  const getDataKeyAtIndex = useCallback((index: number): string | null => {
    const list = itemsRef.current;
    if (index < 0 || index >= list.length) return null;
    return getItemKeyRef.current(list[index], index);
  }, []);
  /** 滚动锚点控制器 */
  const anchor = useScrollAnchor({
    scrollerRef,
    contentRef,
    vlistHandleRef,
    smoothScroll,
    startMargin: topPadding,
  });
  /** 底部跟随内边距 ref */
  const bottomFollowInsetRef = useRef(0);
  bottomFollowInsetRef.current =
    anchor.spacerHeight + freezeSpacerHeightRef.current;
  /** 设置冻结间隔高度 */
  const setFreezeSpacerHeight = useCallback(
    (height: number) => {
      const next = Math.max(0, height);
      if (
        Math.abs(next - freezeSpacerHeightRef.current) <=
        FREEZE_REASSERT_TOLERANCE_PX
      )
        return;
      freezeSpacerHeightRef.current = next;
      bottomFollowInsetRef.current = anchor.spacerHeight + next;
      if (freezeSpacerRef.current) {
        freezeSpacerRef.current.style.height = `${next}px`;
      }
    },
    [anchor.spacerHeight],
  );
  /** 获取自然(不含冻结间隔)滚动高度 */
  const getNaturalScrollHeight = useCallback(() => {
    const el = scrollerRef.current;
    return el
      ? Math.max(
          el.clientHeight,
          el.scrollHeight - freezeSpacerHeightRef.current,
        )
      : 0;
  }, []);
  /** 维持冻结滚动范围 */
  const maintainFreezeScrollRange = useCallback(
    (pendingAnchorSpacerDelta = 0) => {
      const naturalHeight = getNaturalScrollHeight();
      const baseline = freezeBaselineScrollHeightRef.current ?? naturalHeight;
      freezeBaselineScrollHeightRef.current = baseline;
      // 待处理的间隔收缩会在下一次 React 提交时移除范围,所以现在预留。
      // 待处理的增长在进入 DOM 前不提供范围;提前计入会留下一帧让浏览器
      // 在间隔提交前钳制 scrollTop
      const pendingRangeLoss = Math.min(0, pendingAnchorSpacerDelta);
      setFreezeSpacerHeight(
        Math.max(0, baseline - (naturalHeight + pendingRangeLoss)),
      );
    },
    [getNaturalScrollHeight, setFreezeSpacerHeight],
  );
  /** 清除冻结状态 */
  const clearFreeze = useCallback(() => {
    freezeAnchorRef.current = null;
    freezeBaselineScrollHeightRef.current = null;
    userScrollGestureRef.current = false;
    setFreezeSpacerHeight(0);
  }, [setFreezeSpacerHeight]);
  /** 底部跟随是否被抑制 */
  const isBottomFollowSuppressed = useCallback(
    () =>
      scrollDriverRef.current === 'user' ||
      anchor.isPinned() ||
      (preserveScrollAnchorRef.current && !turnHandedOffRef.current),
    [anchor],
  );
  /** 获取底部跟随内边距 */
  const getBottomFollowInset = useCallback(
    () => bottomFollowInsetRef.current,
    [],
  );
  /** 自动贴底控制器 */
  const autoStick = useAutoStickToBottom({
    scrollerRef,
    getBottomInset: getBottomFollowInset,
    smoothScroll,
    isAtBottom: atBottom.isAtBottom,
    isLocked: isBottomFollowSuppressed,
    markStuck: atBottom.notifyProgrammaticStick,
  });

  /** 更新滚动到底部按钮可见性 */
  const updateScrollToBottomButtonVisibility = useCallback(() => {
    const el = scrollerRef.current;
    const nextVisible =
      el && !smoothScroll.isAnimating()
        ? isMoreThanOneViewportFromBottom(el, bottomFollowInsetRef.current)
        : false;
    if (isScrollToBottomButtonVisibleRef.current === nextVisible) return;
    isScrollToBottomButtonVisibleRef.current = nextVisible;
    setIsScrollToBottomButtonVisible(nextVisible);
  }, [smoothScroll]);

  /** 隐藏滚动到底部按钮 */
  const hideScrollToBottomButton = useCallback(() => {
    if (!isScrollToBottomButtonVisibleRef.current) return;
    isScrollToBottomButtonVisibleRef.current = false;
    setIsScrollToBottomButtonVisible(false);
  }, []);

  // ---- 用户持有的视口冻结 --------------------------------------

  /** 解析语义锚点 */
  const resolveSemanticAnchor = useCallback(
    (preferredAnchor?: Element | null) => {
      const scroller = scrollerRef.current;
      if (!scroller) return null;
      let candidate = preferredAnchor;
      if (!candidate) {
        const rect = scroller.getBoundingClientRect();
        candidate =
          scroller.ownerDocument.elementFromPoint?.(
            rect.left + rect.width / 2,
            rect.top + 1,
          ) ?? null;
      }
      const htmlCandidate =
        candidate instanceof HTMLElement ? candidate : candidate?.parentElement;
      if (!htmlCandidate || !scroller.contains(htmlCandidate)) return null;
      const itemElement =
        htmlCandidate.closest<HTMLElement>('[data-message-key]');
      const itemKey = itemElement?.dataset.messageKey;
      if (!itemElement || !itemKey) return null;
      const semanticElement =
        htmlCandidate.closest<HTMLElement>(FREEZE_SEMANTIC_ANCHOR_SELECTOR) ??
        htmlCandidate;
      return itemElement.contains(semanticElement)
        ? { element: semanticElement, itemKey }
        : null;
    },
    [],
  );

  // 捕获稳定的项标识加上可选的可见 DOM 元素。
  // virtua 的 findItemIndex 期望原始的滚动相对偏移并在内部应用 startMargin,
  // 所以 topPadding 不能在此处减去
  /** 捕获冻结锚点 */
  const captureFreezeAnchor = useCallback(
    (preferredAnchor?: Element | null, extendScrollRange = false) => {
      const el = scrollerRef.current;
      const handle = vlistHandleRef.current;
      if (!el || !handle) return;
      const semantic = resolveSemanticAnchor(preferredAnchor);
      const visibleIndex = handle.findItemIndex(el.scrollTop);
      const fallbackIndex = Math.min(
        Math.max(visibleIndex, 0),
        itemsRef.current.length - 1,
      );
      const semanticIndex = semantic
        ? findDataIndexByKey(semantic.itemKey)
        : -1;
      const itemIndex = semanticIndex >= 0 ? semanticIndex : fallbackIndex;
      const itemKey = getDataKeyAtIndex(itemIndex);
      if (!itemKey) {
        freezeAnchorRef.current = null;
        return;
      }
      const scrollerTop = el.getBoundingClientRect().top;
      const element = semantic?.element ?? null;
      freezeAnchorRef.current = {
        itemKey,
        offsetInItem:
          el.scrollTop -
          (Math.max(0, topPadding) + handle.getItemOffset(itemIndex)),
        element,
        elementViewportTop: element
          ? element.getBoundingClientRect().top - scrollerTop
          : null,
      };
      if (extendScrollRange) {
        const naturalHeight = getNaturalScrollHeight();
        freezeBaselineScrollHeightRef.current = Math.max(
          freezeBaselineScrollHeightRef.current ?? 0,
          naturalHeight,
        );
      }
    },
    [
      findDataIndexByKey,
      getDataKeyAtIndex,
      getNaturalScrollHeight,
      resolveSemanticAnchor,
      topPadding,
    ],
  );

  // 首先重新断言语义元素,使一个大虚拟项内的重排被覆盖。
  // 如果 React 替换了该元素,回退到稳定的项 key 及其当前 virtua 偏移。
  // 活跃的用户滚动绝不被对抗;静止的语义锚点在 scrollend 时捕获一次
  /** 重新断言冻结位置 */
  const reassertFreeze = useCallback(() => {
    const frozen = freezeAnchorRef.current;
    const el = scrollerRef.current;
    const content = contentRef.current;
    const handle = vlistHandleRef.current;
    if (!frozen || !el || !handle) return;
    if (
      anchor.isPinned() ||
      smoothScroll.isAnimating() ||
      userScrollGestureRef.current
    )
      return;

    const itemIndex = findDataIndexByKey(frozen.itemKey);
    if (itemIndex < 0) {
      freezeAnchorRef.current = null;
      return;
    }

    const elementItemKey =
      frozen.element?.closest<HTMLElement>('[data-message-key]')?.dataset
        .messageKey;
    if (
      frozen.element &&
      frozen.elementViewportTop != null &&
      frozen.element.isConnected &&
      content?.contains(frozen.element) &&
      elementItemKey === frozen.itemKey
    ) {
      const currentTop =
        frozen.element.getBoundingClientRect().top -
        el.getBoundingClientRect().top;
      const drift = currentTop - frozen.elementViewportTop;
      if (Math.abs(drift) > FREEZE_REASSERT_TOLERANCE_PX) {
        el.scrollTop += drift;
      }
      return;
    }

    const target =
      Math.max(0, topPadding) +
      handle.getItemOffset(itemIndex) +
      frozen.offsetInItem;
    if (Math.abs(el.scrollTop - target) > FREEZE_REASSERT_TOLERANCE_PX) {
      el.scrollTop = target;
    }
  }, [anchor, findDataIndexByKey, smoothScroll, topPadding]);

  // 消息区域的任何直接用户交互将滚轮交给用户:
  // 取消运行时写入者,将底部追踪器锁存到其受保护的 user-scrolled-up 状态
  // (普通的 reset 会被下一次容差内的尺寸变化重新锁存),
  // 并冻结视口在当前位置。活跃的顶钉继续持有而非冻结(同一位置,一个写入者);
  // 如果钉随后释放,冻结接管
  /** 用户接管控制权 */
  const takeUserControl = useCallback(
    (preferredAnchor?: Element | null) => {
      resumeFollowAfterSpacerRef.current = false;
      readNavigationActiveRef.current = false;
      smoothScroll.cancel();
      const wasUserDriven = scrollDriverRef.current === 'user';
      scrollDriverRef.current = 'user';
      atBottom.notifyUserTookControl();
      if (!wasUserDriven) {
        setFreezeSpacerHeight(0);
        freezeBaselineScrollHeightRef.current = getNaturalScrollHeight();
      }
      captureFreezeAnchor(preferredAnchor, wasUserDriven);
      updateScrollToBottomButtonVisibility();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [atBottom, smoothScroll],
  );

  /** 交还给运行时 */
  const handBackToRuntime = useCallback(() => {
    resumeFollowAfterSpacerRef.current = false;
    scrollDriverRef.current = 'runtime';
    clearFreeze();
  }, [clearFreeze]);

  /** 布局后在底部时释放用户控制权 */
  const releaseUserControlIfAtBottomAfterLayout = useCallback(() => {
    const requestedScroller = scrollerRef.current;
    // 本地折叠在与安排其 React 更新相同的事件中请求恢复。
    // 在收缩能将真实底部移到保留的阅读位置之上并使负距离看起来像
    // "已在底部"之前捕获资格。追踪器覆盖非交互转换
    // (例如流式完成)在其提交后请求恢复
    const shouldRecoverAfterLayout =
      atBottom.isAtBottom() ||
      (requestedScroller !== null &&
        Math.abs(
          getRealBottom(requestedScroller, bottomFollowInsetRef.current) -
            requestedScroller.scrollTop,
        ) <= FREEZE_REASSERT_TOLERANCE_PX);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const el = scrollerRef.current;
        if (!el || scrollDriverRef.current !== 'user') return;
        if (!shouldRecoverAfterLayout) return;
        if (
          preserveScrollAnchorRef.current &&
          anchor.spacerHeight > FREEZE_REASSERT_TOLERANCE_PX
        )
          return;
        const realBottom = getRealBottom(el, bottomFollowInsetRef.current);
        // 冻结间隙可在折叠收缩后将 scrollTop 保持在自然内容边缘之下。
        // 那仍然代表实时底部;只有真正在其上方的视口必须保留用户所有权
        if (realBottom - el.scrollTop > FREEZE_REASSERT_TOLERANCE_PX) return;

        turnHandedOffRef.current = true;
        handBackToRuntime();
        el.scrollTop = realBottom;
        atBottom.notifyProgrammaticStick();
        hideScrollToBottomButton();
      });
    });
  }, [
    anchor.spacerHeight,
    atBottom,
    handBackToRuntime,
    hideScrollToBottomButton,
  ]);

  /** 贴到有效底部 */
  const stickToEffectiveBottom = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    smoothScroll.cancel();
    el.scrollTop = getRealBottom(el, bottomFollowInsetRef.current);
    atBottom.notifyProgrammaticStick();
    hideScrollToBottomButton();
  }, [atBottom, hideScrollToBottomButton, smoothScroll]);

  // ---- 包装数据项以包含锚点间隔 --------------------------------

  /** 数据 key 数组 */
  const dataKeys = useMemo(
    () => items.map((value, i) => getItemKey(value, i)),
    [items, getItemKey],
  );
  /** 上一次的数据 key 数组 ref */
  const previousDataKeysRef = useRef<string[]>([]);
  /** 上一次的数据 key 数组 */
  const previousDataKeys = previousDataKeysRef.current;
  /** 是否发生了头部插入 */
  const shift =
    previousDataKeys.length > 0 &&
    dataKeys.length > previousDataKeys.length &&
    dataKeys.indexOf(previousDataKeys[0]) > 0;

  /** 更新上一次的数据 key */
  useEffect(() => {
    previousDataKeysRef.current = dataKeys;
  }, [dataKeys]);

  /** 包装后的数据项数组 */
  const wrappedItems = useMemo<WrappedItem<T>[]>(() => {
    const base = items.map<WrappedItem<T>>((value, i) => ({
      kind: 'data',
      key: dataKeys[i],
      value,
      originalIndex: i,
    }));
    if (anchor.spacerHeight > 0) {
      base.push({
        kind: 'spacer',
        key: '__anchor_spacer__',
        height: anchor.spacerHeight,
      });
    }
    return base;
  }, [items, dataKeys, anchor.spacerHeight]);

  /** 包装项的 getItemKey */
  const wrappedGetItemKey = useCallback(
    (item: WrappedItem<T>) => (item.kind === 'spacer' ? item.key : item.key),
    [],
  );

  /** 包装项的渲染函数 */
  const wrappedRenderItem = useCallback((item: WrappedItem<T>) => {
    if (item.kind === 'spacer') {
      return (
        <div
          key={item.key}
          aria-hidden="true"
          style={{ height: item.height, width: '100%' }}
        />
      );
    }
    // 标记 data-message-index 以便 selectionchange 监听器能将文本选择映射回数据索引
    return (
      <div
        key={item.key}
        data-message-index={item.originalIndex}
        data-message-key={item.key}
        style={{ width: '100%' }}
      >
        {renderItemRef.current(item.value, item.originalIndex)}
      </div>
    );
  }, []);

  // ---- 按主题记忆滚动位置 -------------------------------------------

  /** 滚动位置记忆 hook */
  const { save: saveScrollPosition } = useScrollPositionMemory({
    topicId,
    itemCount: items.length,
    bottomPadding,
    scrollerRef,
    vlistHandleRef,
    getDataKeyAtIndex,
    findDataIndexByKey,
    isAtBottom: atBottom.isAtBottom,
    notifyProgrammaticStick: atBottom.notifyProgrammaticStick,
    suppressBottomFollow: isBottomFollowSuppressed,
    releaseAnchor: anchor.release,
    isAnimating: smoothScroll.isAnimating,
  });

  // ---- ResizeObserver: 分发到锚点 + 自动贴底 --------------------

  /** ResizeObserver 副作用 */
  useLayoutEffect(() => {
    const content = contentRef.current;
    const scroller = scrollerRef.current;
    if (!content || typeof ResizeObserver === 'undefined') return;
    // 延迟到 rAF 执行，避免同步布局写入触发 ResizeObserver loop
    let rafId = 0;
    let timeoutId = 0;
    const observer = new ResizeObserver(() => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (timeoutId) clearTimeout(timeoutId);
        // 延迟到新 macrotask，让浏览器完成本轮 ResizeObserver 投递
        timeoutId = window.setTimeout(() => {
          timeoutId = 0;
          let userDrives = scrollDriverRef.current === 'user';
          if (userDrives) {
            // 在锚点重新断言 scrollTop 之前从当前已提交的 DOM 恢复范围。
            // 折叠收缩可能已让浏览器钳制它而更大的 React 间隔仍在等待
            maintainFreezeScrollRange();
          }
          const wasBottomFollowSuppressed = isBottomFollowSuppressed();
          const wasPinned = anchor.isPinned();
          // 锚点优先:它可能调整间隔高度。自动贴底之后读取 scrollHeight,
          // 所以任何钉驱动的布局变化都会反映
          const nextAnchorSpacerHeight = anchor.onContentSizeChange();
          const pendingAnchorSpacerDelta =
            nextAnchorSpacerHeight - anchor.spacerHeight;
          const pinReleasedByContent = wasPinned && !anchor.isPinned();
          if (
            !userDrives &&
            !anchor.isPinned() &&
            anchor.spacerHeight > 0 &&
            nextAnchorSpacerHeight === 0
          ) {
            // 运行时跟随完全消耗了释放的间隔预算。密封该预算使后来的内容收缩
            // 无法复活空白范围
            anchor.release();
          }
          if (userDrives) {
            // 用户持有视口时钉释放:在钉离开的位置重新捕获冻结,
            // 而非将轮次交给底部跟随
            if (pinReleasedByContent) captureFreezeAnchor();
          } else {
            // 钉因回复超出其下方空间(溢出视口)而释放。将轮次交给底部跟随:
            // 丢弃 preserve 抑制并吸附到实时底部,使流式现在贴到底部
            // 而非冻结用户消息在顶部
            if (pinReleasedByContent && preserveScrollAnchorRef.current) {
              turnHandedOffRef.current = true;
            }
            if (wasBottomFollowSuppressed || isBottomFollowSuppressed()) {
              atBottom.reset();
            }
          }
          const shouldResumeFollowOnThisGrowth =
            userDrives &&
            resumeFollowAfterSpacerRef.current &&
            preserveScrollAnchorRef.current &&
            !anchor.isPinned() &&
            anchor.spacerHeight <= FREEZE_REASSERT_TOLERANCE_PX &&
            nextAnchorSpacerHeight <= FREEZE_REASSERT_TOLERANCE_PX;
          if (shouldResumeFollowOnThisGrowth) {
            // 上一次布局传递在视口保持冻结时消耗了最后的准备间隔。
            // 这次新的内容增长现在可以在自动贴底运行前转移所有权,
            // 因此正常的平滑跟随恢复而没有中间的即时跳转
            anchor.release();
            turnHandedOffRef.current = true;
            handBackToRuntime();
            userDrives = false;
          }
          // 用户驱动时锁定(写入方面是空操作),但保持其滚动尺寸簿记最新
          // 以便运行时接管时使用
          autoStick.onContentSizeChange();
          if (userDrives) {
            // 用户驱动时的唯一写入者:将冻结视口保持在刚调整大小的内容上
            // (流式增长、块切换、编辑器/视口变化、异步渲染)
            maintainFreezeScrollRange(pendingAnchorSpacerDelta);
            reassertFreeze();
          } else {
            if (pinReleasedByContent && preserveScrollAnchorRef.current) {
              stickToEffectiveBottom();
            }
            // 喂给底部追踪器使其状态机保持最新
            const el = scrollerRef.current;
            if (
              el &&
              !wasBottomFollowSuppressed &&
              !isBottomFollowSuppressed() &&
              !smoothScroll.isAnimating()
            ) {
              const viewportSize = el.clientHeight;
              atBottom.notifySizeChange({
                offset: el.scrollTop,
                scrollSize: getEffectiveScrollSize(el, anchor.spacerHeight),
                viewportSize,
              });
            }
          }
          updateScrollToBottomButtonVisibility();
        }, 0);
      });
    });
    observer.observe(content);
    // 也观察滚动容器 - 编辑器可展开(长粘贴)并在不改变内容高度的情况下
    // 收缩视口。没有这个,间隔会保持为旧视口尺寸并变成消息下方的幻影滚动空间
    if (scroller) observer.observe(scroller);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (timeoutId) clearTimeout(timeoutId);
      observer.disconnect();
    };
  }, [
    anchor,
    atBottom,
    autoStick,
    captureFreezeAnchor,
    handBackToRuntime,
    isBottomFollowSuppressed,
    maintainFreezeScrollRange,
    reassertFreeze,
    smoothScroll,
    stickToEffectiveBottom,
    updateScrollToBottomButtonVisibility,
  ]);

  // ---- 响应 preserve-anchor 锁的边沿 -----------------------------

  // 此 effect 处理 preserveScrollAnchor 的两个边沿
  //
  // 下降沿(助手完成流式) - 回收间隔。钉住时间隔是单调的:
  // 它增长以保持用户消息在视口顶部,绝不在每个流式块上收缩
  // (那会在视口下抖动 scrollHeight)。超出视口的长回复已在中途释放
  // (needed === 0)并交给底部跟随;短回复(needed > 0)保持钉住。
  // 衰减只在 ResizeObserver 的 onContentSizeChange 内运行,
  // 而流式结束转换(状态 pending->done)通常不带 DOM 尺寸变化 -
  // 所以没有这里的推动,刚满足的间隔可能作为幻影空白块 lingering
  // 直到下一次无关的调整。在下降沿重新运行一次尺寸变化传递
  //
  // 上升沿(新生成开始) - 重置手动控制门使新轮次从钉顶开始
  // 而非继承前一轮次的"用户接管"状态
  /** 锚点 ref(用于在 effect 中访问最新值) */
  const anchorRef = useRef(anchor);
  anchorRef.current = anchor;
  /** stickToEffectiveBottom ref */
  const stickToEffectiveBottomRef = useRef(stickToEffectiveBottom);
  stickToEffectiveBottomRef.current = stickToEffectiveBottom;
  // 冻结回调在锚点间隔状态变化时改变标识。
  // 下降沿的 RAF 必须在这些重新渲染中存活(取消它会静默跳过间隔回收),
  // 所以 effect 通过 ref 读取它们并仅保留 preserveScrollAnchor 作为变化依赖
  /** handBackToRuntime ref */
  const handBackToRuntimeRef = useRef(handBackToRuntime);
  handBackToRuntimeRef.current = handBackToRuntime;
  /** maintainFreezeScrollRange ref */
  const maintainFreezeScrollRangeRef = useRef(maintainFreezeScrollRange);
  maintainFreezeScrollRangeRef.current = maintainFreezeScrollRange;
  /** reassertFreeze ref */
  const reassertFreezeRef = useRef(reassertFreeze);
  reassertFreezeRef.current = reassertFreeze;
  /** 上一次的 preserveScrollAnchor */
  const wasPreservingScrollAnchorRef = useRef(preserveScrollAnchor);
  /** preserveScrollAnchor 变化时的 effect */
  useEffect(() => {
    const wasPreserving = wasPreservingScrollAnchorRef.current;
    wasPreservingScrollAnchorRef.current = preserveScrollAnchor;
    if (preserveScrollAnchor) {
      // 上升沿 - 新生成开始:轮次边界清除驱动状态,
      // 使新轮次从运行时驱动开始而非继承前一轮次中或空闲时锁定的接管
      if (!wasPreserving) {
        readNavigationActiveRef.current = false;
        smoothScroll.cancel();
        turnHandedOffRef.current = false;
        handBackToRuntimeRef.current();
      }
      return;
    }
    if (!wasPreserving) return;
    // 流式结束不是导航边界。图片、语法高亮和懒加载预览之后仍可调整大小,
    // 所以用户持有的视口保留其所有权直到用户返回底部或新轮次开始
    const userDrives = scrollDriverRef.current === 'user';
    if (!userDrives) handBackToRuntimeRef.current();
    const raf = requestAnimationFrame(() => {
      // 流式结束后,已返回真实底部的用户不再需要释放的钉范围。
      // 在此处清除因为可能没有后续的滚动或调整事件来回收它
      const currentScroller = scrollerRef.current;
      const deferredResume = resumeFollowAfterSpacerRef.current;
      const isAtRealBottom =
        currentScroller !== null &&
        Math.abs(
          getRealBottom(currentScroller, bottomFollowInsetRef.current) -
            currentScroller.scrollTop,
        ) <= FREEZE_REASSERT_TOLERANCE_PX;
      if (atBottom.isAtBottom() && (!deferredResume || isAtRealBottom)) {
        anchorRef.current.release({ clearSpacer: true });
        handBackToRuntimeRef.current();
        if (!deferredResume) stickToEffectiveBottomRef.current();
        return;
      }
      if (userDrives) maintainFreezeScrollRangeRef.current();
      const nextAnchorSpacerHeight = anchorRef.current.onContentSizeChange();
      if (userDrives) {
        maintainFreezeScrollRangeRef.current(
          nextAnchorSpacerHeight - anchorRef.current.spacerHeight,
        );
        reassertFreezeRef.current();
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [atBottom, preserveScrollAnchor, smoothScroll]);

  // ---- scrollToTopKey 触发:钉住指定项 -------------------------

  /** 上一次的 scrollToTopKey */
  const lastScrollToTopKeyRef = useRef<string | undefined>(undefined);
  /** 是否已为 scroll key 挂载过 */
  const didMountForScrollKeyRef = useRef(false);
  // 上一次渲染提交的 preserveScrollAnchor - 即当前提交之前轮次是否已在流式。
  // 让钉 effect 区分新的空闲->新轮次发送和流式中插入。尾随 effect(下方)
  // 在钉 effect 读取先前值之后同步它
  /** 流式之前是否在进行的标记 */
  const wasStreamingBeforeUserMessageRef = useRef(preserveScrollAnchor);

  /** scrollToTopKey 变化时的 effect */
  useEffect(() => {
    const previous = lastScrollToTopKeyRef.current;
    lastScrollToTopKeyRef.current = scrollToTopKey;
    if (!didMountForScrollKeyRef.current) {
      didMountForScrollKeyRef.current = true;
      return;
    }
    if (!scrollToTopKey || scrollToTopKey === previous) return;
    // 新用户消息出现。仅当它开始新轮次(之前主题空闲)时钉到顶部。
    // 如果轮次已在流式 - 排队的后续进入实时轮次 - 将新消息钉到顶部
    // 会猛拉视图并与前一个助手仍在增长的响应对抗(我们正在修复的不稳定性)。
    // 将滚动留给底部跟随
    if (wasStreamingBeforeUserMessageRef.current) return;
    const idx = findDataIndexByKey(scrollToTopKey);
    if (idx < 0) return;
    readNavigationActiveRef.current = false;
    smoothScroll.cancel();
    anchor.pinTo(idx);
    atBottom.reset();
    // 新用户轮次:消息刚钉到顶部,所以运行时再次驱动,
    // 无论之前是否携带了接管
    turnHandedOffRef.current = false;
    handBackToRuntime();
  }, [
    anchor,
    atBottom,
    findDataIndexByKey,
    handBackToRuntime,
    scrollToTopKey,
    smoothScroll,
  ]);

  // 在上方钉 effect 读取先前渲染的值之后同步"轮次是否已在流式"标记。
  // 每次提交运行使下一次新用户消息提交看到它到达时流式是否在进行
  /** 同步流式标记的尾随 effect */
  useEffect(() => {
    wasStreamingBeforeUserMessageRef.current = preserveScrollAnchor;
  });

  // 初始滚动在挂载时由上方的 useScrollPositionMemory 拥有:
  // 它恢复此主题的已保存锚点,或在没有可恢复内容时滚动到最新消息

  // ---- 滚动 / 滚轮处理器 ---------------------------------------

  /** 滚轮防抖计时器 ref */
  const wheelTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 上次滚轮方向 */
  const lastWheelDirRef = useRef<'up' | 'down' | 'none'>('none');
  /** 上次滚动偏移量 */
  const lastScrollOffsetRef = useRef(0);

  /** 滚轮事件处理 */
  const onWheel = useCallback(
    (event: WheelEvent) => {
      markUserInput();
      const dir: 'up' | 'down' | 'none' =
        event.deltaY < 0 ? 'up' : event.deltaY > 0 ? 'down' : 'none';
      lastUserInputDirectionRef.current = dir;
      if (readNavigationActiveRef.current && dir !== 'none') {
        takeUserControl();
      }
      if (smoothScroll.isAnimating() && dir === 'up') {
        smoothScroll.cancel();
      }
      lastWheelDirRef.current = dir;
      if (wheelTimeoutRef.current) clearTimeout(wheelTimeoutRef.current);
      wheelTimeoutRef.current = setTimeout(() => {
        lastWheelDirRef.current = 'none';
      }, SCROLL_WHEEL_DEBOUNCE_MS);
    },
    [markUserInput, smoothScroll, takeUserControl],
  );

  /** onReachTop ref */
  const onReachTopRef = useRef(onReachTop);
  onReachTopRef.current = onReachTop;

  /** 通知到达顶部(如果接近) */
  const maybeNotifyReachTop = useCallback(
    (offset: number) => {
      if (!hasMoreTop) return;
      const handle = vlistHandleRef.current;
      if (!handle) return;
      const topmostIdx = handle.findItemIndex(offset);
      if (topmostIdx < topReachOverscanItems) {
        onReachTopRef.current?.();
      }
    },
    [hasMoreTop, topReachOverscanItems],
  );

  /** 滚动事件处理 */
  const onScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const offset = el.scrollTop;
    const delta = offset - lastScrollOffsetRef.current;
    // 只有真正的用户滚动(最近的滚轮/指针/键盘)被视为意图。
    // virtua 的重测量补偿跳转和子元素 scrollIntoView 调用也触发滚动事件,
    // 没有前置输入
    const recentInputDirection = lastUserInputDirectionRef.current;
    const inputDirectionMatchesScroll =
      recentInputDirection === 'none' ||
      delta === 0 ||
      (recentInputDirection === 'up' ? delta < 0 : delta > 0);
    const hasRecentUserScrollIntent =
      performance.now() - lastUserInputAtRef.current <
        USER_SCROLL_INPUT_WINDOW_MS && inputDirectionMatchesScroll;
    const isUserInitiated =
      userScrollGestureRef.current || hasRecentUserScrollIntent;
    // 程序化底部跟随在视口仍在追赶时发出滚动事件。忽略正向进度、亚阈值抖动,
    // 以及任何非用户滚动:virtua 的重测量补偿在流式中将 scrollTop 向后移动数十像素,
    // 在其上取消跟随会使流式上下抖动。只有真正的向上用户手势接管
    if (smoothScroll.isAnimating()) {
      if (!isUserInitiated || delta > -SCROLL_TAKEOVER_THRESHOLD_PX) {
        lastScrollOffsetRef.current = offset;
        return;
      }
      smoothScroll.cancel();
    }
    const realBottom = getRealBottom(el, bottomFollowInsetRef.current);
    const shouldReassertBottomAfterProgrammaticDrift =
      !isUserInitiated &&
      scrollDriverRef.current === 'runtime' &&
      atBottom.isAtBottom() &&
      !isBottomFollowSuppressed() &&
      realBottom - offset > FREEZE_REASSERT_TOLERANCE_PX;
    if (shouldReassertBottomAfterProgrammaticDrift) {
      // virtua 可能在用户最终向下滚轮的相反方向补偿刚测量的底部项。
      // 没有调整供自动贴底观察,所以从滚动事件本身恢复实时边缘
      // 而非留下持续间隙直到下一行换行
      lastScrollOffsetRef.current = offset;
      stickToEffectiveBottom();
      return;
    }
    const viewportSize = el.clientHeight;
    const scrollSize = getEffectiveScrollSize(el, bottomFollowInsetRef.current);
    anchor.onUserScroll(offset, isUserInitiated);
    const wheelDir = lastWheelDirRef.current;
    const direction: 'up' | 'down' | 'none' =
      wheelDir !== 'none'
        ? wheelDir
        : delta < 0
          ? 'up'
          : delta > 0
            ? 'down'
            : 'none';
    lastScrollOffsetRef.current = offset;
    if (scrollDriverRef.current === 'user') {
      if (isUserInitiated) {
        userScrollGestureRef.current = true;
        if (direction === 'up') resumeFollowAfterSpacerRef.current = false;
        // 重排校正在整个手势中保持暂停。仅在此处扩展收缩基准;
        // 语义 DOM 锚点在 scrollend 时捕获一次,避免在每个滚动事件上
        // 读取 elementFromPoint/layout
        const naturalHeight = getNaturalScrollHeight();
        freezeBaselineScrollHeightRef.current = Math.max(
          freezeBaselineScrollHeightRef.current ?? 0,
          naturalHeight,
        );
        atBottom.notifyScroll({
          offset,
          scrollSize,
          viewportSize,
          direction,
          userInitiated: true,
        });
        // 释放的顶钉间隔仍让用户在真实内容边缘下方移动。穿过该有效底部阈值
        // 绝不能交还控制权:在那里回收间隔会钳制 scrollTop 并将用户消息
        // 掉到视口底部。显式滚动到底部是在跟随恢复前清除临时范围的安全路径
        const hasTemporaryBottomRange =
          bottomFollowInsetRef.current > FREEZE_REASSERT_TOLERANCE_PX;
        const hasReleasedAnchorRange =
          anchor.spacerHeight > FREEZE_REASSERT_TOLERANCE_PX;
        const canReclaimTemporaryRange = !preserveScrollAnchorRef.current;
        if (
          atBottom.isAtBottom() &&
          (!hasTemporaryBottomRange || canReclaimTemporaryRange)
        ) {
          turnHandedOffRef.current = true;
          anchor.release(
            hasTemporaryBottomRange ? { clearSpacer: true } : undefined,
          );
          handBackToRuntime();
          if (hasTemporaryBottomRange) stickToEffectiveBottom();
        } else if (atBottom.isAtBottom() && hasTemporaryBottomRange) {
          if (hasReleasedAnchorRange) {
            // 准备期间,间隔衰减和底部跟随绝不能一起写入 scrollTop。
            // 记住用户返回了实时边缘但保持冻结视口作为唯一写入者
            // 直到自然内容消耗该间隔;ResizeObserver 完成交接
            resumeFollowAfterSpacerRef.current = true;
          } else {
            // 仅冻结间隙可在实时边缘立即丢弃;与锚点间隔不同,
            // 它不保护已发送消息的准备布局
            turnHandedOffRef.current = true;
            handBackToRuntime();
          }
        }
      } else {
        // 内容收缩可在本运行时的 ResizeObserver 运行前钳制 scrollTop,
        // 而 virtua 可能在该观察者之后应用自己的重测量补偿。
        // 在滚动边界关闭两个排序窗口:恢复任何丢失的范围,
        // 然后在浏览器绘制漂移前同步重新断言视口锚点
        maintainFreezeScrollRange();
        reassertFreeze();
        updateScrollToBottomButtonVisibility();
        saveScrollPosition();
        return;
      }
    } else {
      // preserve 轮次中钉已消失(刚释放或从未有)时的滚动将治理交给底部追踪器,
      // 使到达底部重新启用自动贴底。onUserScroll 先运行且有输入门控,
      // 所以钉仅在真实用户滚动时掉落
      if (preserveScrollAnchorRef.current && !anchor.isPinned()) {
        turnHandedOffRef.current = true;
      }
      if (isUserInitiated && direction === 'up') {
        userScrollGestureRef.current = true;
        // 向上用户滚动是像任何其他交互一样的接管
        takeUserControl();
      } else if (isBottomFollowSuppressed()) {
        atBottom.reset();
      } else {
        atBottom.notifyScroll({
          offset,
          scrollSize,
          viewportSize,
          direction,
          userInitiated: isUserInitiated,
        });
        if (isUserInitiated && direction !== 'none' && !atBottom.isAtBottom()) {
          userScrollGestureRef.current = true;
          takeUserControl();
        }
      }
    }
    updateScrollToBottomButtonVisibility();
    saveScrollPosition();
    maybeNotifyReachTop(offset);
  }, [
    anchor,
    atBottom,
    getNaturalScrollHeight,
    handBackToRuntime,
    isBottomFollowSuppressed,
    maintainFreezeScrollRange,
    maybeNotifyReachTop,
    reassertFreeze,
    saveScrollPosition,
    smoothScroll,
    stickToEffectiveBottom,
    takeUserControl,
    updateScrollToBottomButtonVisibility,
  ]);

  /** 滚动结束处理 */
  const onScrollEnd = useCallback(() => {
    lastWheelDirRef.current = 'none';
    if (scrollDriverRef.current === 'user' && userScrollGestureRef.current) {
      captureFreezeAnchor(undefined, true);
    }
    userScrollGestureRef.current = false;
    // 滚动已静止 - 捕获精确的静止位置,绕过调节进行中 onScroll 保存的节流
    saveScrollPosition(true);
  }, [captureFreezeAnchor, saveScrollPosition]);
  /** 滚动容器事件处理器集合 */
  const scrollerProps = useMemo(
    () => ({ onWheel, onScroll, onScrollEnd }),
    [onScroll, onScrollEnd, onWheel],
  );

  // ---- 选择存活的 keepMounted ----------------------------------

  /** 当前选择索引 */
  const [selectionIndex, setSelectionIndex] = useState<number | null>(null);

  /** 监听 selectionchange 以保持选中项挂载 */
  useEffect(() => {
    const handler = (): void => {
      const sel =
        typeof document !== 'undefined' ? document.getSelection() : null;
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
        setSelectionIndex(null);
        return;
      }
      const anchorNode = sel.anchorNode;
      if (!anchorNode) {
        setSelectionIndex(null);
        return;
      }
      const baseEl =
        anchorNode instanceof Element ? anchorNode : anchorNode.parentElement;
      const indexed = baseEl?.closest('[data-message-index]');
      const idx = indexed
        ? Number(indexed.getAttribute('data-message-index'))
        : NaN;
      setSelectionIndex(Number.isFinite(idx) ? idx : null);
    };
    document.addEventListener('selectionchange', handler);
    return () => document.removeEventListener('selectionchange', handler);
  }, []);

  /** 需要保持挂载的索引列表 */
  const keepMounted = useMemo<readonly number[]>(() => {
    const indices = new Set<number>();
    if (selectionIndex != null) indices.add(selectionIndex);
    for (const key of keepMountedKeys) {
      const index = items.findIndex(
        (item, itemIndex) => getItemKey(item, itemIndex) === key,
      );
      if (index >= 0) indices.add(index);
    }
    return [...indices];
  }, [getItemKey, items, keepMountedKeys, selectionIndex]);

  // ---- 命令式 API ---------------------------------------------

  /** 阅读导航(滚动到指定位置) */
  const navigateForReading = useCallback(
    (
      getTarget: (scroller: HTMLElement) => number,
      behavior: ScrollBehavior,
      getPreferredAnchor?: () => Element | null,
    ) => {
      const el = scrollerRef.current;
      if (!el) return;

      readNavigationActiveRef.current = false;
      smoothScroll.cancel();
      anchor.release({ clearSpacer: true });
      handBackToRuntime();
      turnHandedOffRef.current = true;
      atBottom.notifyUserTookControl();

      const resolveTarget = () => {
        const current = scrollerRef.current;
        if (!current) return 0;
        return Math.min(
          getRealBottom(current, bottomFollowInsetRef.current),
          Math.max(0, getTarget(current)),
        );
      };
      const finish = () => {
        if (!readNavigationActiveRef.current) return;
        readNavigationActiveRef.current = false;
        takeUserControl(getPreferredAnchor?.() ?? null);
      };

      if (behavior === 'smooth') {
        readNavigationActiveRef.current = true;
        smoothScroll.scrollTo(resolveTarget, { onComplete: finish });
      } else {
        el.scrollTop = resolveTarget();
        takeUserControl(getPreferredAnchor?.() ?? null);
      }
    },
    [anchor, atBottom, handBackToRuntime, smoothScroll, takeUserControl],
  );

  /** 滚动到底部 */
  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'instant') => {
      readNavigationActiveRef.current = false;
      // 显式滚动到底部释放任何锚点 - 调用方想要绝对底部,
      // 而非用户消息顶部位置
      anchor.release({ clearSpacer: true });
      // 用户选择了实时边缘:在解析目标前丢弃冻结范围。
      // 锚点间隔在其状态更新提交前保持,所以当前目标仍排除两个临时间隔
      turnHandedOffRef.current = true;
      handBackToRuntime();
      const el = scrollerRef.current;
      if (!el) return;
      const target = getRealBottom(el, bottomFollowInsetRef.current);
      if (behavior === 'smooth') {
        smoothScroll.scrollTo(() => {
          const current = scrollerRef.current;
          return current
            ? getRealBottom(current, bottomFollowInsetRef.current)
            : 0;
        });
      } else {
        smoothScroll.cancel();
        el.scrollTop = target;
      }
      atBottom.notifyProgrammaticStick();
      hideScrollToBottomButton();
    },
    [
      anchor,
      atBottom,
      handBackToRuntime,
      hideScrollToBottomButton,
      smoothScroll,
    ],
  );

  /** 滚动到顶部 */
  const scrollToTop = useCallback(
    (behavior: ScrollBehavior = 'instant') => {
      navigateForReading(() => 0, behavior);
    },
    [navigateForReading],
  );

  /** 暴露命令式 API */
  useImperativeHandle(
    handleRef,
    (): MessageVirtualListHandle => ({
      scrollToBottom,
      scrollToTop,
      scrollToKey: (key, align = 'start') => {
        if (findDataIndexByKey(key) < 0) return;
        navigateForReading(
          (scroller) => {
            const handle = vlistHandleRef.current;
            const idx = findDataIndexByKey(key);
            if (!handle || idx < 0) return scroller.scrollTop;
            const start = Math.max(0, topPadding) + handle.getItemOffset(idx);
            const size = handle.getItemSize(idx);
            if (align === 'center')
              return start - (scroller.clientHeight - size) / 2;
            if (align === 'end') return start + size - scroller.clientHeight;
            return start;
          },
          'smooth',
          () => {
            const elements =
              contentRef.current?.querySelectorAll<HTMLElement>(
                '[data-message-key]',
              ) ?? [];
            return (
              Array.from(elements).find(
                (element) => element.dataset.messageKey === key,
              ) ?? null
            );
          },
        );
      },
      scrollToElement: (element) => {
        navigateForReading(
          (scroller) => {
            if (!element.isConnected) return scroller.scrollTop;
            return (
              scroller.scrollTop +
              element.getBoundingClientRect().top -
              scroller.getBoundingClientRect().top
            );
          },
          'smooth',
          () => (element.isConnected ? element : null),
        );
      },
      isAtBottom: atBottom.isAtBottom,
      getScrollElement: () => scrollerRef.current,
    }),
    [
      atBottom.isAtBottom,
      findDataIndexByKey,
      navigateForReading,
      scrollToBottom,
      scrollToTop,
      topPadding,
    ],
  );

  return {
    scrollerRef,
    contentRef,
    freezeSpacerRef,
    vlistHandleRef,
    wrappedItems,
    wrappedGetItemKey,
    wrappedRenderItem:
      wrappedRenderItem as ChatVirtualizerRuntime<T>['wrappedRenderItem'],
    shift,
    keepMounted,
    scrollerProps,
    isScrollToBottomButtonVisible,
    takeUserControl,
    releaseUserControlIfAtBottomAfterLayout,
    scrollToBottom,
    markUserInput,
  };
}

// 项元素包装器保留在此处供参考/未来标记;
// 目前 wrapped renderItem 路径通过项自身的子元素添加 data-message-index
// (renderItem 调用方)。如果选择存活每项属性再次变得需要,
// 通过包装 wrappedRenderItem 重新引入
/** 项元素组件类型 */
export type ItemElement = (props: {
  index: number;
  style: CSSProperties;
  children: React.ReactNode;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
}) => React.ReactElement<any>;
