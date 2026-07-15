/**
 * 聊天视图的虚拟化消息列表组件
 *
 * 基于 virtua 的 <Virtualizer> 构建,提供 O(log n) 项偏移、
 * 声明式 keepMounted 用于选择存活、以及 shift 用于头部插入无视觉跳转 -
 * 无需拥有过去抖动根源的基础 DOM 窗口化 + ResizeObserver 调度代码
 *
 * 聊天特定行为(atBottom 状态机、带滚轮取消的 RAF 平滑滚动、
 * 发送时滚动用户消息到顶部)位于 chatVirtualizerRuntime。
 * 本组件仅负责 JSX 集成
 *
 * 改造说明:
 * - 原 @cherrystudio/ui 的 Button/Tooltip/Scrollbar 替换为 antd + styled-components
 * - 原 lucide-react 的 ArrowDown 替换为 @ant-design/icons 的 ArrowDownOutlined
 * - 原 react-i18next 的 useTranslation 替换为硬编码中文(项目未集成 i18n)
 */

import { ArrowDownOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import { type MutableRefObject, type ReactNode, type Ref, useCallback, useEffect, useRef, useState } from 'react';
import { Virtualizer, type VirtualizerHandle } from 'virtua';

import { ScrollOwnershipProvider } from './ScrollOwnershipContext';
import {
  ContentWrapper,
  FreezeSpacer,
  ScrollContainer,
  ScrollToBottomBtn,
  ScrollToBottomLayer,
  TopSpacer,
  VirtualListRoot
} from './MessageVirtualList.styles';
import { type MessageVirtualListHandle, useChatVirtualizerRuntime } from './chatVirtualizerRuntime';

/** 默认顶部内边距(像素) */
export const MESSAGE_VIRTUAL_LIST_DEFAULT_TOP_PADDING_PX = 6;
/** 默认底部内边距(像素) */
export const MESSAGE_VIRTUAL_LIST_DEFAULT_BOTTOM_PADDING_PX = 12;
/** 滚动到底部按钮默认底部偏移(像素) */
const MESSAGE_SCROLL_TO_BOTTOM_BUTTON_DEFAULT_BOTTOM_OFFSET_PX = 24;
/** 键盘滚动按键集合 */
const KEYBOARD_SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']);
/** 键盘激活元素选择器 */
const KEYBOARD_ACTIVATION_SELECTOR = 'button,a,input,textarea,select,[role="button"]';

/**
 * 判断键盘事件是否为滚动意图
 * @param event 键盘事件
 * @param scroller 滚动容器
 * @returns 是否为滚动意图
 */
function isKeyboardScrollIntent(event: KeyboardEvent, scroller: HTMLElement): boolean {
  if (KEYBOARD_SCROLL_KEYS.has(event.key)) return true;
  if (event.key !== ' ' && event.key !== 'Spacebar') return false;
  const target = event.target instanceof HTMLElement ? event.target : null;
  return target === scroller || !target?.closest(KEYBOARD_ACTIVATION_SELECTOR);
}

/**
 * 判断元素是否拥有垂直滚轮
 * @param element 待检测元素
 * @param deltaY 垂直增量
 * @returns 是否拥有滚轮
 */
function ownsVerticalWheel(element: HTMLElement, deltaY: number): boolean {
  const style = getComputedStyle(element);
  const overflowY = style.overflowY;
  if (overflowY !== 'auto' && overflowY !== 'scroll') return false;
  const maxScrollTop = element.scrollHeight - element.clientHeight;
  if (maxScrollTop <= 0) return false;
  // 包含的视口拥有整个滚轮手势,包括其边界。
  // 普通嵌套滚动器在用尽范围后仍会链式传递,保留其现有行为
  if (style.overscrollBehaviorY === 'contain' || style.overscrollBehaviorY === 'none') return true;
  return deltaY < 0 ? element.scrollTop > 0 : element.scrollTop < maxScrollTop;
}

/**
 * 判断滚轮事件是否被嵌套滚动器拥有
 * @param event 滚轮事件
 * @param scroller 主滚动容器
 * @returns 是否被嵌套滚动器拥有
 */
function isWheelOwnedByNestedScroller(event: WheelEvent, scroller: HTMLElement): boolean {
  const target = event.target instanceof Element ? event.target : null;
  let element = target instanceof HTMLElement ? target : target?.parentElement;
  while (element && element !== scroller) {
    if (ownsVerticalWheel(element, event.deltaY)) return true;
    element = element.parentElement;
  }
  return false;
}

/** 导出句柄类型 */
export type { MessageVirtualListHandle };

/** 消息虚拟列表的 Props */
export interface MessageVirtualListProps<T> {
  /** 数据项数组(时间顺序,最旧在前)。DOM 顺序 = 显示顺序 */
  items: T[];
  /** 每个数据项的稳定唯一 key */
  getItemKey(item: T, index: number): string;
  /** 渲染单个数据项 */
  renderItem(item: T, index: number): ReactNode;
  /** 每个项的初始像素估算,随测量细化 */
  estimateSize?: number;
  /** 每侧离屏渲染的项数,用于平滑滚动 */
  overscan?: number;
  /** 最顶部渲染索引在 overscan 范围内时触发(接近列表起始) */
  onReachTop?(): void;
  /** 是否还有更旧的数据可加载(控制 onReachTop) */
  hasMoreTop?: boolean;
  /** 滚动的命令式 API */
  handleRef?: Ref<MessageVirtualListHandle>;
  /** 应用到外部滚动容器的 className */
  className?: string;
  /** 滚动容器就绪回调 */
  onScrollContainerReady?(element: HTMLDivElement): void;
  /** 应用到外部滚动容器的 style */
  style?: React.CSSProperties;
  /** 最旧消息之前的额外空白 */
  topPadding?: number;
  /** 最新消息之后的额外空白 */
  bottomPadding?: number;
  /** 调用方希望滚动到视口顶部的消息 key(通常是发送后的最新用户消息) */
  forceScrollToBottomKey?: string;
  /** 在响应下方仍在流式时保持顶部锚点稳定 */
  preserveScrollAnchor?: boolean;
  /** 拥有活跃本地 UI 状态时需保持挂载的稳定项 key */
  keepMountedKeys?: readonly string[];
  /** 运行时远离底部时是否渲染浮动滚动到底部按钮 */
  showScrollToBottomButton?: boolean;
  /** 浮动滚动到底部按钮距视口底部的距离 */
  scrollToBottomButtonBottomOffset?: number;
  /** 主题 id,用于跨重新挂载记忆和恢复滚动位置 */
  topicId?: string;
}

/**
 * 虚拟化消息列表组件
 * 泛型组件,支持任意数据类型
 */
export function MessageVirtualList<T>({
  items,
  getItemKey,
  renderItem,
  estimateSize,
  overscan = 6,
  onReachTop,
  hasMoreTop = false,
  handleRef,
  className,
  onScrollContainerReady,
  style,
  topPadding = MESSAGE_VIRTUAL_LIST_DEFAULT_TOP_PADDING_PX,
  bottomPadding = MESSAGE_VIRTUAL_LIST_DEFAULT_BOTTOM_PADDING_PX,
  forceScrollToBottomKey,
  preserveScrollAnchor,
  keepMountedKeys,
  showScrollToBottomButton = false,
  scrollToBottomButtonBottomOffset = MESSAGE_SCROLL_TO_BOTTOM_BUTTON_DEFAULT_BOTTOM_OFFSET_PX,
  topicId
}: MessageVirtualListProps<T>): React.ReactElement {
  /** 聊天虚拟列表运行时 */
  const runtime = useChatVirtualizerRuntime({
    items,
    getItemKey,
    renderItem,
    onReachTop,
    hasMoreTop,
    handleRef,
    topReachOverscanItems: overscan,
    topPadding,
    scrollToTopKey: forceScrollToBottomKey,
    topicId,
    bottomPadding,
    preserveScrollAnchor,
    keepMountedKeys
  });
  /** 滚动容器元素状态 */
  const [scrollerElement, setScrollerElement] = useState<HTMLDivElement | null>(null);
  /** 从运行时解构常用值 */
  const { scrollToBottom, markUserInput, takeUserControl } = runtime;
  /** 滚轮事件处理器 */
  const { onWheel } = runtime.scrollerProps;
  /** 设置滚动容器 ref 的回调 */
  const setScrollerRef = useCallback(
    (element: HTMLDivElement | null) => {
      // React 18 的 RefObject.current 为只读,此处通过 MutableRefObject 类型断言写入
      (runtime.scrollerRef as MutableRefObject<HTMLDivElement | null>).current = element;
      setScrollerElement(element);
      if (element) {
        onScrollContainerReady?.(element);
      }
    },
    [onScrollContainerReady, runtime.scrollerRef]
  );

  /** 滚轮事件监听 effect */
  useEffect(() => {
    if (!scrollerElement) return;
    /** 滚轮事件处理 */
    const handleWheel = (event: WheelEvent) => {
      // 纯水平滚轮既不滚动此列表也不表示垂直意图 - 绝不能夺走滚动所有权
      if (event.deltaY === 0) return;
      if (isWheelOwnedByNestedScroller(event, scrollerElement)) {
        takeUserControl(event.target instanceof Element ? event.target : null);
        return;
      }
      onWheel(event);
    };
    scrollerElement.addEventListener('wheel', handleWheel, { passive: true });
    return () => scrollerElement.removeEventListener('wheel', handleWheel);
  }, [onWheel, scrollerElement, takeUserControl]);

  // 直接交互立即将视口交给用户,但只有实际滚动信号才播种滚动手势。
  // 将这两个概念分开可防止点击触发的重排被误认为用户滚动,
  // 而指针拖拽保持长滚动条手势活跃直到 scrollend。
  // 只有在滚动容器内按下的拖拽才算:从外部进入的拖拽
  // (在编辑器中开始的文本选择)不带滚动意图,
  // 标记它会让并发的 virtua 重测量跳转被读作用户滚动离开
  /** 指针是否在滚动容器内按下 */
  const pointerDownInsideScrollerRef = useRef(false);
  /** 指针/键盘事件监听 effect */
  useEffect(() => {
    if (!scrollerElement) return;
    const ownerDocument = scrollerElement.ownerDocument;
    /** 指针按下处理 */
    const onPointerDown = (event: PointerEvent) => {
      pointerDownInsideScrollerRef.current = true;
      if (event.target === scrollerElement) markUserInput();
      takeUserControl(event.target instanceof Element ? event.target : null);
    };
    /** 指针移动处理 */
    const onPointerMove = (event: PointerEvent) => {
      if (event.buttons !== 0 && pointerDownInsideScrollerRef.current) markUserInput();
    };
    // 释放可落在任何地方(滚动条拖拽在列表外结束),所以手势标志在文档级别重置
    /** 指针结束处理 */
    const onPointerEnd = () => {
      pointerDownInsideScrollerRef.current = false;
    };
    /** 键盘按下处理 */
    const onKeyDown = (event: KeyboardEvent) => {
      takeUserControl(event.target instanceof Element ? event.target : null);
      if (isKeyboardScrollIntent(event, scrollerElement)) markUserInput();
    };
    scrollerElement.addEventListener('pointerdown', onPointerDown, { passive: true });
    scrollerElement.addEventListener('pointermove', onPointerMove, { passive: true });
    ownerDocument.addEventListener('pointerup', onPointerEnd, { passive: true });
    ownerDocument.addEventListener('pointercancel', onPointerEnd, { passive: true });
    scrollerElement.addEventListener('keydown', onKeyDown);
    return () => {
      scrollerElement.removeEventListener('pointerdown', onPointerDown);
      scrollerElement.removeEventListener('pointermove', onPointerMove);
      ownerDocument.removeEventListener('pointerup', onPointerEnd);
      ownerDocument.removeEventListener('pointercancel', onPointerEnd);
      scrollerElement.removeEventListener('keydown', onKeyDown);
    };
  }, [markUserInput, scrollerElement, takeUserControl]);

  /** 滚动到底部按钮点击处理 */
  const handleScrollToBottom = useCallback(() => {
    scrollToBottom('smooth');
  }, [scrollToBottom]);

  /** 是否应显示滚动到底部按钮 */
  const shouldShowScrollToBottomButton = showScrollToBottomButton && runtime.isScrollToBottomButtonVisible;

  return (
    <VirtualListRoot data-message-virtual-list-root style={style}>
      <ScrollContainer ref={setScrollerRef} className={className} data-message-virtual-list-scroller>
        <ContentWrapper ref={runtime.contentRef as Ref<HTMLDivElement>} $bottomPadding={bottomPadding}>
          <ScrollOwnershipProvider
            scrollContainerRef={runtime.scrollerRef}
            requestFollowRecovery={runtime.releaseUserControlIfAtBottomAfterLayout}
            viewportBottomInset={bottomPadding}>
            {topPadding > 0 && <TopSpacer aria-hidden="true" data-message-virtual-list-top-spacer $height={topPadding} />}
            <Virtualizer
              ref={runtime.vlistHandleRef as Ref<VirtualizerHandle>}
              scrollRef={runtime.scrollerRef}
              data={runtime.wrappedItems}
              itemSize={estimateSize}
              bufferSize={Math.max(200, overscan * (estimateSize ?? 200))}
              shift={runtime.shift}
              keepMounted={runtime.keepMounted}
              startMargin={topPadding}
              onScroll={runtime.scrollerProps.onScroll}
              onScrollEnd={runtime.scrollerProps.onScrollEnd}>
              {runtime.wrappedRenderItem}
            </Virtualizer>
          </ScrollOwnershipProvider>
        </ContentWrapper>
        {/* 在内容包装器之外:锚点从 contentRef.scrollHeight 派生其自然内容尺寸,
            此运行时拥有的间隙不能膨胀该测量(它会使钉住的间隔塌陷) */}
        <FreezeSpacer ref={runtime.freezeSpacerRef as Ref<HTMLDivElement>} aria-hidden="true" data-message-virtual-list-freeze-spacer />
      </ScrollContainer>
      {shouldShowScrollToBottomButton && (
        <ScrollToBottomLayer $bottomOffset={scrollToBottomButtonBottomOffset}>
          <Tooltip title="回到底部" placement="top">
            <ScrollToBottomBtn
              type="button"
              aria-label="回到底部"
              data-testid="message-scroll-to-bottom-button"
              onClick={handleScrollToBottom}>
              <ArrowDownOutlined />
            </ScrollToBottomBtn>
          </Tooltip>
        </ScrollToBottomLayer>
      )}
    </VirtualListRoot>
  );
}
