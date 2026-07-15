/**
 * 滚动锚点:将一个列表项固定到视口顶部
 *
 * 实现:在虚拟列表的数据数组末尾追加一个间隔项
 * virtua 像测量普通项一样测量它并纳入偏移表,因此:
 *   - scrollSize 自然延伸,无需对抗 CSS 内边距
 *   - scrollToIndex(anchorIdx,'start') 开箱即用
 *   - 选择存活的 keepMounted 索引保持有效(间隔项始终在末尾)
 *
 * 间隔项高度维持使不变式 anchorOffset + viewportHeight <= scrollSize 成立
 * 释放触发:用户滚离锚点超过阈值 / 自然内容增长足够 / 外部调用 release()
 */

import { type RefObject, useCallback, useMemo, useRef, useState } from 'react';
import type { VListHandle } from 'virtua';

import type { SmoothScrollController } from './useSmoothScrollAnimation';

/** 用户滚离锚点超过此值时释放 */
const RELEASE_TOLERANCE_PX = 16;
/** 程序化滚动漂移超过此值时重新断言锚点位置 */
const REASSERT_TOLERANCE_PX = 2;
/** 锚点接近顶部的判定阈值(像素) */
const ANCHOR_NEAR_TOP_PX = 24;

/** 滚动锚点 hook 的输入 */
export interface ScrollAnchorInputs {
  /** 滚动容器 ref */
  scrollerRef: RefObject<HTMLElement | null>;
  /** 内容容器 ref(可选,用于读取 scrollHeight) */
  contentRef?: RefObject<HTMLElement | null>;
  /** virtua 的 VListHandle ref */
  vlistHandleRef: RefObject<VListHandle | null>;
  /** 平滑滚动控制器 */
  smoothScroll: SmoothScrollController;
  /** 虚拟列表之前的真实内容(对应 virtua 的 startMargin) */
  startMargin?: number;
}

/** 滚动锚点的对外 API */
export interface ScrollAnchor {
  /** 追加到虚拟列表数据数组的间隔项高度,0 表示无间隔 */
  spacerHeight: number;
  /** 查询当前是否已固定锚点 */
  isPinned(): boolean;
  /**
   * 将 dataIndex 处的数据项固定到视口顶部
   * 必须在包含间隔项的包装项已渲染后调用
   */
  pinTo(dataIndex: number): void;
  /**
   * 释放固定
   * 默认保留间隔项让增长内容填充;传 clearSpacer 在调用方已移到有效底部时移除间隔
   */
  release(options?: { clearSpacer?: boolean }): void;
  /**
   * 调用方在每次观测到内容尺寸变化时调用
   * 返回下一次 React 提交计划的间隔高度
   */
  onContentSizeChange(): number;
  /**
   * 调用方在每次滚动事件时调用
   * isUserInitiated 必填,强制每次调用声明来源
   */
  onUserScroll(offset: number, isUserInitiated: boolean): void;
}

/**
 * 创建滚动锚点控制器
 */
export function useScrollAnchor({
  scrollerRef,
  contentRef,
  vlistHandleRef,
  smoothScroll,
  startMargin = 0
}: ScrollAnchorInputs): ScrollAnchor {
  /** 已固定项的数据索引,或 null */
  const anchorIndexRef = useRef<number | null>(null);
  /** 锚点项的最后已知偏移量 */
  const anchorOffsetRef = useRef<number>(0);
  /** 上次固定时的自然(非间隔)滚动尺寸 */
  const lastPinnedNaturalRef = useRef(0);
  /** 是否需要在首次测量后收紧初始间隔 */
  const shouldTightenInitialSpacerRef = useRef(false);
  /** 用户滚离后保留的总尺寸预算 */
  const releasedSpacerTargetSizeRef = useRef<number | null>(null);
  /** 间隔项高度(React 状态) */
  const [spacerHeight, setSpacerHeight] = useState(0);

  /** 计算指定数据索引的锚点滚动偏移量 */
  const getAnchorScrollOffset = useCallback(
    (dataIndex: number): number | null => {
      const handle = vlistHandleRef.current;
      if (!handle) return null;
      return Math.max(0, startMargin) + handle.getItemOffset(dataIndex);
    },
    [startMargin, vlistHandleRef]
  );

  /** 计算自然(不含间隔)可滚动尺寸 */
  const getNaturalScrollableSize = useCallback((): number => {
    const el = scrollerRef.current;
    const handle = vlistHandleRef.current;
    if (!el || !handle) return 0;
    // 内容容器优先,否则回退到滚动容器
    const contentScrollHeight = contentRef?.current?.scrollHeight ?? 0;
    const scrollHeight = contentScrollHeight > 0 ? contentScrollHeight : el.scrollHeight;
    return Math.max(0, scrollHeight - spacerHeight);
  }, [contentRef, scrollerRef, spacerHeight, vlistHandleRef]);

  /** 计算当前需要的间隔高度 */
  const computeNeededSpacer = useCallback((): number => {
    const el = scrollerRef.current;
    const dataIdx = anchorIndexRef.current;
    if (!el || dataIdx == null) return 0;
    const anchorOffset = getAnchorScrollOffset(dataIdx);
    if (anchorOffset == null) return 0;
    const viewport = el.clientHeight;
    const natural = getNaturalScrollableSize();
    return Math.max(0, anchorOffset + viewport - natural);
  }, [getAnchorScrollOffset, getNaturalScrollableSize, scrollerRef]);

  /** 将指定数据索引固定到视口顶部 */
  const pinTo = useCallback(
    (dataIndex: number) => {
      const el = scrollerRef.current;
      const handle = vlistHandleRef.current;
      if (!el || !handle) return;
      releasedSpacerTargetSizeRef.current = null;
      anchorIndexRef.current = dataIndex;
      anchorOffsetRef.current = getAnchorScrollOffset(dataIndex) ?? 0;
      // 初始时过分配间隔到至少一个完整视口,后续收紧
      const needed = computeNeededSpacer();
      setSpacerHeight(Math.max(el.clientHeight, needed));
      lastPinnedNaturalRef.current = getNaturalScrollableSize();
      shouldTightenInitialSpacerRef.current = true;
      // 在应用间隔的渲染提交后滚动该项到顶部
      requestAnimationFrame(() => {
        const h = vlistHandleRef.current;
        if (!h) return;
        h.scrollToIndex(dataIndex, { align: 'start' });
        anchorOffsetRef.current = getAnchorScrollOffset(dataIndex) ?? anchorOffsetRef.current;
      });
    },
    [computeNeededSpacer, getAnchorScrollOffset, getNaturalScrollableSize, scrollerRef, vlistHandleRef]
  );

  /** 释放固定 */
  const release = useCallback((options?: { clearSpacer?: boolean }) => {
    anchorIndexRef.current = null;
    releasedSpacerTargetSizeRef.current = null;
    shouldTightenInitialSpacerRef.current = false;
    // 默认保留间隔,仅当调用方明确要求时清除
    if (options?.clearSpacer) {
      setSpacerHeight((height) => (height === 0 ? height : 0));
    }
  }, []);

  /** 内容尺寸变化处理:调整间隔并重新断言锚点位置 */
  const onContentSizeChange = useCallback(() => {
    const el = scrollerRef.current;
    const handle = vlistHandleRef.current;
    if (!el || !handle) return spacerHeight;

    if (anchorIndexRef.current != null) {
      // 刷新已知的锚点偏移
      anchorOffsetRef.current = getAnchorScrollOffset(anchorIndexRef.current) ?? anchorOffsetRef.current;
      // 锚点已在自然滚动范围顶部时无需间隔
      if (anchorOffsetRef.current <= Math.max(0, startMargin) + ANCHOR_NEAR_TOP_PX) {
        if (spacerHeight !== 0) setSpacerHeight(0);
        anchorIndexRef.current = null;
        releasedSpacerTargetSizeRef.current = null;
        shouldTightenInitialSpacerRef.current = false;
        return 0;
      }
      const naturalNow = getNaturalScrollableSize();
      const contentGrew = naturalNow > lastPinnedNaturalRef.current;
      lastPinnedNaturalRef.current = naturalNow;
      const needed = computeNeededSpacer();
      let nextSpacerHeight = spacerHeight;
      if (needed === 0) {
        // 回复已超出锚点下方空间:释放固定,流转给底部跟随
        if (spacerHeight !== 0) setSpacerHeight(0);
        anchorIndexRef.current = null;
        releasedSpacerTargetSizeRef.current = null;
        shouldTightenInitialSpacerRef.current = false;
        nextSpacerHeight = 0;
      } else if (needed > spacerHeight) {
        setSpacerHeight(needed);
        shouldTightenInitialSpacerRef.current = false;
        nextSpacerHeight = needed;
      } else if (needed < spacerHeight && (!contentGrew || shouldTightenInitialSpacerRef.current)) {
        // 内容稳定时收紧间隔到刚好所需
        setSpacerHeight(needed);
        shouldTightenInitialSpacerRef.current = false;
        nextSpacerHeight = needed;
      } else {
        shouldTightenInitialSpacerRef.current = false;
      }
      // 重新断言锚点位置:纠正流式增长期间的漂移
      if (anchorIndexRef.current != null && !smoothScroll.isAnimating()) {
        const target = anchorOffsetRef.current;
        if (Math.abs(el.scrollTop - target) > REASSERT_TOLERANCE_PX) {
          el.scrollTop = target;
        }
      }
      return nextSpacerHeight;
    }

    const releasedTargetSize = releasedSpacerTargetSizeRef.current;
    if (releasedTargetSize != null) {
      // 保留一个总尺寸预算,直到自然内容消耗掉它
      const needed = Math.max(0, releasedTargetSize - getNaturalScrollableSize());
      if (Math.abs(needed - spacerHeight) > REASSERT_TOLERANCE_PX) {
        setSpacerHeight(needed);
      }
      return needed;
    } else if (spacerHeight > 0) {
      // 运行时拥有的释放:随自然内容增长衰减间隔
      const naturalAvailable = getNaturalScrollableSize();
      const wouldBeNeeded = Math.max(0, anchorOffsetRef.current + el.clientHeight - naturalAvailable);
      if (wouldBeNeeded < spacerHeight) {
        setSpacerHeight(wouldBeNeeded);
        return wouldBeNeeded;
      }
    }
    return spacerHeight;
  }, [
    computeNeededSpacer,
    getAnchorScrollOffset,
    getNaturalScrollableSize,
    scrollerRef,
    smoothScroll,
    spacerHeight,
    startMargin,
    vlistHandleRef
  ]);

  /** 用户滚动处理:判定是否应释放固定 */
  const onUserScroll = useCallback(
    (offset: number, isUserInitiated: boolean) => {
      const dataIdx = anchorIndexRef.current;
      if (dataIdx == null) return;
      // 平滑滚动自身的写入会触发滚动事件,忽略
      if (smoothScroll.isAnimating()) return;
      // 从 virtua 的测量表刷新锚点偏移,抵消重测量补偿
      const liveAnchorOffset = getAnchorScrollOffset(dataIdx);
      if (liveAnchorOffset != null) anchorOffsetRef.current = liveAnchorOffset;
      const deviated = Math.abs(offset - anchorOffsetRef.current) > RELEASE_TOLERANCE_PX;
      // 仅真实用户滚动释放固定
      const willRelease = deviated && isUserInitiated;
      if (willRelease) {
        releasedSpacerTargetSizeRef.current = spacerHeight > 0 ? getNaturalScrollableSize() + spacerHeight : null;
        anchorIndexRef.current = null;
      }
    },
    [getAnchorScrollOffset, getNaturalScrollableSize, smoothScroll, spacerHeight]
  );

  /** 查询当前是否已固定 */
  const isPinned = useCallback(() => anchorIndexRef.current != null, []);

  return useMemo(
    () => ({
      spacerHeight,
      isPinned,
      pinTo,
      release,
      onContentSizeChange,
      onUserScroll
    }),
    [isPinned, onContentSizeChange, onUserScroll, pinTo, release, spacerHeight]
  );
}
