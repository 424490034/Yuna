import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import styled from 'styled-components';

/** 虚拟列表属性 */
export interface VirtualListProps<T> {
  /** 数据 */
  items: T[];
  /** 行高 */
  rowHeight: number;
  /** 容器高度 */
  height: number;
  /** 行键 */
  getKey: (item: T) => string;
  /** 行渲染 */
  renderRow: (item: T, index: number) => React.ReactNode;
  /** 表头 */
  header?: React.ReactNode;
  /** 表头高度 */
  headerHeight?: number;
  /** 空态 */
  empty?: React.ReactNode;
  /** 额外预渲染行数 */
  overscan?: number;
  /** 需要滚动到的行索引 */
  scrollToIndex?: number;
}

/** 滚动容器 */
const ScrollRoot = styled.div<{ $height: number }>`
  position: relative;
  width: 100%;
  min-height: 0;
  height: ${(props) => `${props.$height}px`};
  overflow: auto;
  overscroll-behavior: contain;
`;

/** 内容占位 */
const Spacer = styled.div<{ $height: number }>`
  position: relative;
  width: 100%;
  height: ${(props) => `${props.$height}px`};
`;

/** 表头容器 */
const HeaderSticky = styled.div`
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--dl-background);
`;

/** 绝对定位行 */
const AbsoluteRow = styled.div<{ $top: number; $height: number }>`
  position: absolute;
  top: ${(props) => `${props.$top}px`};
  left: 0;
  right: 0;
  height: ${(props) => `${props.$height}px`};
`;

/**
 * 固定行高虚拟列表
 * @param props 列表属性
 * @returns 虚拟列表元素
 */
export function VirtualList<T>({
  items,
  rowHeight,
  height,
  getKey,
  renderRow,
  header,
  headerHeight = 0,
  empty,
  overscan = 5,
  scrollToIndex,
}: VirtualListProps<T>) {
  // 当前滚动位置
  const [scrollTop, setScrollTop] = useState(0);
  // 滚动容器引用
  const containerRef = useRef<HTMLDivElement | null>(null);

  // 滚动时更新偏移
  const handleScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop);
  }, []);

  // 外部高度变化时重置滚动位置
  useEffect(() => {
    if (containerRef.current) {
      setScrollTop(containerRef.current.scrollTop);
    }
  }, [height]);

  // 计算可视窗口
  const viewportHeight = Math.max(0, height - headerHeight);

  // 滚动到指定行
  useEffect(() => {
    if (scrollToIndex === undefined || scrollToIndex < 0) {
      return;
    }
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const targetTop = headerHeight + scrollToIndex * rowHeight;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + viewportHeight;
    if (targetTop < viewTop) {
      container.scrollTop = Math.max(0, targetTop - headerHeight);
    } else if (targetTop + rowHeight > viewBottom) {
      container.scrollTop = targetTop + rowHeight - viewportHeight;
    }
  }, [headerHeight, rowHeight, scrollToIndex, viewportHeight]);
  const startIndex = Math.max(
    0,
    Math.floor(Math.max(0, scrollTop - headerHeight) / rowHeight) - overscan,
  );
  const visibleCount =
    Math.ceil(viewportHeight / rowHeight) + overscan * 2 + 1;
  const endIndex = Math.min(items.length, startIndex + visibleCount);

  // 切分可视数据
  const visibleItems = useMemo(
    () => items.slice(startIndex, endIndex),
    [items, startIndex, endIndex],
  );

  return (
    <ScrollRoot ref={containerRef} onScroll={handleScroll} $height={height}>
      {header ? <HeaderSticky>{header}</HeaderSticky> : null}
      {items.length === 0 ? empty : null}
      {items.length > 0 ? (
        <Spacer $height={items.length * rowHeight}>
          {visibleItems.map((item, offset) => {
            const index = startIndex + offset;
            return (
              <AbsoluteRow
                key={getKey(item)}
                $top={index * rowHeight}
                $height={rowHeight}
              >
                {renderRow(item, index)}
              </AbsoluteRow>
            );
          })}
        </Spacer>
      ) : null}
    </ScrollRoot>
  );
}
