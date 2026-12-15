import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { useGatewayStatus } from '../../../../openclaw/apis/gateway';
import { useGatewayStore } from '../../../../openclaw/stores/gateway';
import { useTickTimer } from './TickTimerProvider';
import { useWallpaperSuspended } from '../../../providers/WallpaperVisibilityProvider';

/* Gateway 状态类型 */
type MacOSOpenClawGatewayState =
  | 'running'
  | 'stopped'
  | 'error'
  | 'starting'
  | 'reconnecting';

/* OpenClaw 共享状态上下文类型 */
type MacOSOpenClawStatusContextValue = {
  gatewayState: MacOSOpenClawGatewayState;
  gatewayLabel: string;
  gatewayError: string | null;
  isOpenClawRunning: boolean;
  refreshGatewayStatus: () => Promise<void>;
};

/* Provider 入参类型 */
type MacOSOpenClawStatusProviderProps = {
  children: ReactNode;
};

/* Gateway 状态中文映射 */
const GATEWAY_STATE_LABEL: Record<MacOSOpenClawGatewayState, string> = {
  starting: '启动中',
  running: '已连接',
  stopped: '未启动',
  error: '错误',
  reconnecting: '重连中',
};

/* OpenClaw 共享状态上下文 */
const MacOSOpenClawStatusContext = createContext<
  MacOSOpenClawStatusContextValue | undefined
>(undefined);

/* macOS OpenClaw 状态 Provider */
export const MacOSOpenClawStatusProvider: React.FC<
  MacOSOpenClawStatusProviderProps
> = ({ children }) => {
  /* Gateway 状态 */
  const gatewayStatus = useGatewayStore(
    useCallback((state) => state.status, []),
  );

  /* Gateway 状态写入器 */
  const setGatewayStatus = useGatewayStore(
    useCallback((state) => state.setStatus, []),
  );

  /* Gateway 状态请求 */
  const [, gatewayStatusFetch] = useGatewayStatus();

  /* 统一定时器注册器 */
  const { register } = useTickTimer();

  /* 壁纸运行态挂起标记 */
  const suspended = useWallpaperSuspended();

  /* Gateway 状态刷新回调引用 */
  const refreshGatewayStatusRef = useRef<() => Promise<void>>(async () => {});

  /* Gateway 状态轮询回调 */
  const refreshGatewayStatus = useCallback(async () => {
    try {
      const response = await gatewayStatusFetch();
      if (response?.data) {
        setGatewayStatus({
          state: response.data.state,
          port: response.data.port ?? 18789,
          pid: response.data.pid,
          error: response.data.error,
        });
      }
    } catch {
      /* 轮询失败时保留最近一次状态 */
    }
  }, [gatewayStatusFetch, setGatewayStatus]);

  /* 同步 Gateway 状态刷新回调 */
  useEffect(() => {
    refreshGatewayStatusRef.current = refreshGatewayStatus;
  }, [refreshGatewayStatus]);

  /* 注册 Gateway 共享轮询，挂起期间跳过请求 */
  useEffect(() => {
    const unregister = register(
      'macos-openclaw-status',
      () => {
        if (suspended) return;
        return refreshGatewayStatusRef.current();
      },
      3,
    );
    return unregister;
  }, [register, suspended]);

  /* Gateway 状态枚举 */
  const gatewayState = useMemo<MacOSOpenClawGatewayState>(() => {
    return gatewayStatus.state ?? 'stopped';
  }, [gatewayStatus.state]);

  /* OpenClaw 是否可用 */
  const isOpenClawRunning = useMemo(() => {
    return gatewayState === 'running';
  }, [gatewayState]);

  /* Gateway 展示文案 */
  const gatewayLabel = useMemo(() => {
    return GATEWAY_STATE_LABEL[gatewayState] ?? GATEWAY_STATE_LABEL.stopped;
  }, [gatewayState]);

  /* Gateway 错误文案 */
  const gatewayError = useMemo(() => {
    return gatewayStatus.error ?? null;
  }, [gatewayStatus.error]);

  /* 上下文值 */
  const value = useMemo<MacOSOpenClawStatusContextValue>(
    () => ({
      gatewayState,
      gatewayLabel,
      gatewayError,
      isOpenClawRunning,
      refreshGatewayStatus,
    }),
    [
      gatewayError,
      gatewayLabel,
      gatewayState,
      isOpenClawRunning,
      refreshGatewayStatus,
    ],
  );

  return (
    <MacOSOpenClawStatusContext.Provider value={value}>
      {children}
    </MacOSOpenClawStatusContext.Provider>
  );
};

/* 获取 macOS OpenClaw 共享状态 */
export const useMacOSOpenClawStatus = (): MacOSOpenClawStatusContextValue => {
  const context = useContext(MacOSOpenClawStatusContext);
  if (!context) {
    throw new Error(
      'useMacOSOpenClawStatus must be used within a MacOSOpenClawStatusProvider',
    );
  }
  return context;
};
