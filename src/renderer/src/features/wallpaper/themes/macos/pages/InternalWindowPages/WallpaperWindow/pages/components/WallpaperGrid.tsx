import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Empty, Spin } from 'antd';
import styled from 'styled-components';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useDebouncedCallback } from 'use-debounce';
import { DesktopWallpaperModel } from '../consts/types';
import { WallpaperCard } from './WallpaperCard';
import { useWallpaperAssignPlayVideo } from '../../../../../../../../videoDesktop/apis/control';
import { useWallpaperMediaConfigContext } from '../../../../../../../providers/useWallpaperMediaConfig';
import {
  GRID_PADDING_X,
  ROW_ESTIMATE_HEIGHT,
  ROW_GAP,
  resolveGridColumns,
} from '../utils/gridLayout';

interface WallpaperGridProps {
  wallpapers: DesktopWallpaperModel[];
  loading: boolean;
  selectedId: string;
}

/** 虚拟行上下预渲染数量（兼顾顺滑与内存） */
const OVERSCAN_ROWS = 4;
/** 切换壁纸防抖延迟（与既有交互一致，避免重复提交） */
const ASSIGN_DEBOUNCE_MS = 300;

/** 壁纸网格：行虚拟化，仅挂载可视区域附近的卡片，避免大数据量下 DOM 膨胀拖慢滚动 */
export const WallpaperGrid = memo(function WallpaperGrid({
  wallpapers,
  loading,
  selectedId,
}: WallpaperGridProps) {
  /** 滚动容器（同时作为虚拟滚动测量基准） */
  const scrollRef = useRef<HTMLDivElement | null>(null);
  /** 当前列数（按容器可用宽度自适应） */
  const [columns, setColumns] = useState<number>(() =>
    resolveGridColumns(typeof window === 'undefined' ? 1200 : window.innerWidth),
  );

  /** 壁纸窗口标识（切换投放请求需要） */
  const { wallpaperId } = useWallpaperMediaConfigContext();
  /** 投放切换请求（上移到网格层，避免每张卡各持一个请求 hook） */
  const [, assignPlayVideoFetch] = useWallpaperAssignPlayVideo();

  /** 统一防抖的投放切换（整个网格只保留一个计时器） */
  const assignPlayDebounced = useDebouncedCallback(
    useCallback(
      async (videoId: number, listId: string) => {
        await assignPlayVideoFetch({
          data: {
            wallpaperWindowId: wallpaperId,
            videoId,
            wallpaperPlayerListPattern: listId !== 'all' ? +listId : undefined,
          },
        });
      },
      [assignPlayVideoFetch, wallpaperId],
    ),
    ASSIGN_DEBOUNCE_MS,
    { leading: false, trailing: true },
  );

  /** 点击卡片切换壁纸（携带当前页签） */
  const handleSelect = useCallback(
    (videoId: number) => {
      assignPlayDebounced(videoId, selectedId);
    },
    [assignPlayDebounced, selectedId],
  );

  /** 按容器宽度计算列数：内嵌窗口可缩放，容器宽度比窗口宽度更准确 */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) {
      return undefined;
    }
    /** 依据容器可用宽度刷新列数 */
    const updateColumns = () => {
      const width = el.clientWidth - GRID_PADDING_X * 2;
      setColumns(resolveGridColumns(width));
    };
    updateColumns();
    const observer = new ResizeObserver(updateColumns);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /** 虚拟行数量（按列数切分；列数下限 1） */
  const rowCount = Math.ceil(wallpapers.length / Math.max(1, columns));

  /** 行虚拟器：只挂载可视区域附近的若干行 */
  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_ESTIMATE_HEIGHT,
    overscan: OVERSCAN_ROWS,
  });

  /** 页签变化时回到顶部 */
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [selectedId]);

  /** 列数变化时重新测量行高（列宽变化会影响卡片高度基准） */
  useEffect(() => {
    rowVirtualizer.measure();
  }, [columns, rowVirtualizer]);

  if (loading) {
    return (
      <StateWrap>
        <Spin size="large" tip="加载中..." />
      </StateWrap>
    );
  }

  if (!wallpapers || wallpapers.length === 0) {
    return (
      <StateWrap>
        <Empty
          description={<StateText>暂无壁纸</StateText>}
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          imageStyle={{ opacity: 0.5 }}
        />
      </StateWrap>
    );
  }

  return (
    <GridScroll ref={scrollRef} id="scrollableDiv">
      <VirtualCanvas $height={rowVirtualizer.getTotalSize()}>
        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
          const start = virtualRow.index * columns;
          const rowItems = wallpapers.slice(start, start + columns);
          return (
            <VirtualRow
              key={virtualRow.index}
              data-index={virtualRow.index}
              ref={rowVirtualizer.measureElement}
              $offset={virtualRow.start}
            >
              <RowGrid $columns={columns} $gap={ROW_GAP}>
                {rowItems.map((wallpaper) => (
                  <WallpaperCard
                    key={wallpaper.id}
                    wallpaper={wallpaper}
                    onSelect={handleSelect}
                  />
                ))}
              </RowGrid>
            </VirtualRow>
          );
        })}
      </VirtualCanvas>
    </GridScroll>
  );
});

const StateWrap = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
`;

const StateText = styled.span`
  color: var(--theme-window-text-secondary);
`;

const GridScroll = styled.div`
  width: 100%;
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 ${GRID_PADDING_X}px ${GRID_PADDING_X}px;
`;

/** 虚拟滚动画布：撑起总高度，内部绝对定位虚拟行 */
const VirtualCanvas = styled.div<{ $height: number }>`
  position: relative;
  width: 100%;
  height: ${({ $height }) => $height}px;
`;

/** 虚拟行：绝对定位 + transform 平移，配合 measureElement 校正行高 */
const VirtualRow = styled.div<{ $offset: number }>`
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  transform: translateY(${({ $offset }) => $offset}px);
`;

/** 行内网格：按列数均分，底部留出行间距 */
const RowGrid = styled.div<{ $columns: number; $gap: number }>`
  display: grid;
  grid-template-columns: repeat(${({ $columns }) => $columns}, minmax(0, 1fr));
  column-gap: ${({ $gap }) => $gap}px;
  padding-bottom: ${({ $gap }) => $gap}px;
  contain: layout paint;
`;
