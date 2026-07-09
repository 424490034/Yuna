import * as React from 'react';
import { ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { DockPosition, isHorizontalDockPosition } from '../consts/dock';
import { useTaskbarInfo } from '../../../apis/taskbar';

type DockMetricsProviderProps = {
  children: ReactNode;
};


type DockMetricsValue = {
  width?: number;
  height?: number;
  bottom: number;
  occupiedHeight: number;
  occupiedWidth: number;
  dockPosition: DockPosition;
  safeArea: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  visible: boolean;
  setDockMetrics: (metrics: DockMetricsSnapshot) => void;
  setDockVisible: (visible: boolean) => void;
};

type DockMetricsSnapshot = {
  width?: number;
  height?: number;
  bottom?: number;
  dockPosition?: DockPosition;
};

type DockMetricsState = DockMetricsSnapshot & {
  bottom: number;
  dockPosition: DockPosition;
  visible: boolean;
};

const InitialDockMetricsValue: DockMetricsValue = {
  bottom: 0,
  occupiedHeight: 0,
  occupiedWidth: 0,
  dockPosition: DockPosition.Bottom,
  safeArea: {
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  visible: false,
  setDockMetrics: () => {},
  setDockVisible: () => {},
};

const DOCK_SIDE_INSET = 12;

const DockMetricsContext = React.createContext(InitialDockMetricsValue);

export const DockMetricsProvider = ({ children }: DockMetricsProviderProps) => {
  const [{ data: taskBar }] = useTaskbarInfo();
  const [metrics, setMetrics] = useState<DockMetricsState>({
    bottom: 0,
    dockPosition: DockPosition.Bottom,
    visible: false,
  });

  const setDockMetrics = useCallback((nextMetrics: DockMetricsSnapshot) => {
    setMetrics((prevMetrics) => {
      const mergedMetrics = {
        ...prevMetrics,
        ...nextMetrics,
      };

      if (
        prevMetrics.width === mergedMetrics.width &&
        prevMetrics.height === mergedMetrics.height &&
        prevMetrics.bottom === mergedMetrics.bottom &&
        prevMetrics.dockPosition === mergedMetrics.dockPosition
      ) {
        return prevMetrics;
      }

      return mergedMetrics;
    });
  }, []);

  const setDockVisible = useCallback((visible: boolean) => {
    setMetrics((prevMetrics) => {
      if (prevMetrics.visible === visible) {
        return prevMetrics;
      }

      return {
        ...prevMetrics,
        visible,
      };
    });
  }, []);

  const value = useMemo<DockMetricsValue>(() => {
    const measuredWidth = metrics.width ?? 0;
    const measuredHeight = metrics.height ?? 0;
    const occupiedHeight =
      metrics.visible && isHorizontalDockPosition(metrics.dockPosition)
        ? measuredHeight + metrics.bottom
        : 0;
    const occupiedWidth =
      metrics.visible && !isHorizontalDockPosition(metrics.dockPosition)
        ? measuredWidth + DOCK_SIDE_INSET
        : 0;
    const edge = taskBar?.edge;
    const taskbarHeight = taskBar?.heightPx ?? 0;
    const taskbarInsets = edge
      ? {
          top: edge === 'top' ? taskbarHeight : 0,
          right: edge === 'right' ? taskbarHeight : 0,
          bottom: edge === 'bottom' ? taskbarHeight : 0,
          left: edge === 'left' ? taskbarHeight : 0,
        }
      : { top: 0, right: 0, bottom: 0, left: 0 };
    const safeArea = taskbarInsets;

    return {
      width: metrics.width,
      height: metrics.height,
      bottom: metrics.bottom,
      occupiedHeight,
      occupiedWidth,
      dockPosition: metrics.dockPosition,
      safeArea,
      visible: metrics.visible,
      setDockMetrics,
      setDockVisible,
    };
  }, [metrics, setDockMetrics, setDockVisible, taskBar]);

  return (
    <DockMetricsContext.Provider value={value}>
      {children}
    </DockMetricsContext.Provider>
  );
};

export const useDockMetrics = () => useContext(DockMetricsContext);
