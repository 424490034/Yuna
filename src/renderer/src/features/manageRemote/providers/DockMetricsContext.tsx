import * as React from 'react';
import {
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import {
  DockPosition,
  isHorizontalDockPosition,
} from '../consts/dock';

// info DockMetricsProvider属性
type DockMetricsProviderProps = {
  children: ReactNode;
};

// info Dock度量值类型
type DockMetricsValue = {
  // info Dock宽度
  width?: number;
  // info Dock高度
  height?: number;
  // info Dock底部偏移
  bottom: number;
  // info 占用高度
  occupiedHeight: number;
  // info 占用宽度
  occupiedWidth: number;
  // info Dock停靠位置
  dockPosition: DockPosition;
  // info 安全区域
  safeArea: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  // info Dock是否可见
  visible: boolean;
  // info 设置Dock度量
  setDockMetrics: (metrics: DockMetricsSnapshot) => void;
  // info 设置Dock可见性
  setDockVisible: (visible: boolean) => void;
};

// info Dock度量快照类型
type DockMetricsSnapshot = {
  width?: number;
  height?: number;
  bottom?: number;
  dockPosition?: DockPosition;
};

// info Dock度量状态类型
type DockMetricsState = DockMetricsSnapshot & {
  bottom: number;
  dockPosition: DockPosition;
  visible: boolean;
};

// info 初始Dock度量值（浏览器环境无任务栏，全部偏移为0）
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

// info Dock侧边间距常量
const DOCK_SIDE_INSET = 12;

// info Dock度量上下文
const DockMetricsContext = React.createContext(InitialDockMetricsValue);

// info DockMetricsProvider
export const DockMetricsProvider = ({
  children,
}: DockMetricsProviderProps) => {
  // info Dock度量状态
  const [metrics, setMetrics] = useState<DockMetricsState>({
    bottom: 0,
    dockPosition: DockPosition.Bottom,
    visible: false,
  });

  // info 设置Dock度量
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

  // info 设置Dock可见性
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

  // info 计算上下文值（浏览器环境无任务栏，safeArea全部为0）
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
    // info 浏览器环境无任务栏，安全区域全部为0
    const safeArea = { top: 0, right: 0, bottom: 0, left: 0 };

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
  }, [metrics, setDockMetrics, setDockVisible]);

  return (
    <DockMetricsContext.Provider value={value}>
      {children}
    </DockMetricsContext.Provider>
  );
};

// info 获取Dock度量上下文
export const useDockMetrics = () => useContext(DockMetricsContext);

