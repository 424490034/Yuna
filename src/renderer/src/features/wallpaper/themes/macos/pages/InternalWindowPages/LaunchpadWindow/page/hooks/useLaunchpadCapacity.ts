import { useEffect, useRef, useState } from 'react';
import { DesktopAppViewMode } from '../../../../../providers';

type ViewModeMetrics = {
  cardHeight: number;
  columnMinWidth: number;
  rowGap: number;
  columnGap: number;
};

const VIEW_MODE_METRICS: Record<DesktopAppViewMode, ViewModeMetrics> = {
  extraLarge: { cardHeight: 155, columnMinWidth: 156, rowGap: 38, columnGap: 34 },
  large: { cardHeight: 135, columnMinWidth: 132, rowGap: 36, columnGap: 30 },
  medium: { cardHeight: 119, columnMinWidth: 106, rowGap: 34, columnGap: 28 },
  small: { cardHeight: 95, columnMinWidth: 82, rowGap: 22, columnGap: 14 },
};

const VIEWPORT_VPAD = 50;
const GRID_VPAD = 36;

const computeCapacity = (params: {
  viewportWidth: number;
  viewportHeight: number;
  viewMode: DesktopAppViewMode;
}): number => {
  const metrics = VIEW_MODE_METRICS[params.viewMode];

  const gridPadH = Math.max(12, Math.min(window.innerWidth * 0.03, 42));
  const availW = params.viewportWidth - 2 * gridPadH;
  const availH = params.viewportHeight - VIEWPORT_VPAD - GRID_VPAD;

  const cols = Math.max(
    1,
    Math.floor(
      (availW + metrics.columnGap) /
        (metrics.columnMinWidth + metrics.columnGap),
    ),
  );
  const rows = Math.max(
    1,
    Math.floor(
      (availH + metrics.rowGap) / (metrics.cardHeight + metrics.rowGap),
    ),
  );

  return cols * rows;
};

type UseLaunchpadCapacityParams = {
  viewportRef: React.RefObject<HTMLDivElement | null>;
  viewMode: DesktopAppViewMode;
};

/** 根据视口尺寸和视图模式动态计算每页可展示的应用数量 */
export const useLaunchpadCapacity = (params: UseLaunchpadCapacityParams) => {
  const { viewportRef, viewMode } = params;
  const [capacity, setCapacity] = useState(35);
  const viewModeRef = useRef(viewMode);

  // 同步 viewMode 到 ref，避免频繁重建 ResizeObserver
  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);

  // 视图模式变化时重新计算容量
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    // 下一次页面容量
    const nextCapacity = computeCapacity({
      viewportWidth: viewport.clientWidth,
      viewportHeight: viewport.clientHeight,
      viewMode,
    });

    setCapacity((prevCapacity) =>
      prevCapacity === nextCapacity ? prevCapacity : nextCapacity,
    );
  }, [viewportRef, viewMode]);

  // 监听视口尺寸变化，动态更新容量
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const measure = () => {
      // 下一次页面容量
      const nextCapacity = computeCapacity({
        viewportWidth: viewport.clientWidth,
        viewportHeight: viewport.clientHeight,
        viewMode: viewModeRef.current,
      });

      setCapacity((prevCapacity) =>
        prevCapacity === nextCapacity ? prevCapacity : nextCapacity,
      );
    };

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(viewport);

    return () => observer.disconnect();
  }, [viewportRef]);

  return capacity;
};
