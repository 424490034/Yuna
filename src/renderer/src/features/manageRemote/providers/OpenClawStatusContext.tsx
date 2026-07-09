import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useOpenClawGatewayStatus } from '../apis/openclaw';
import { useTickTimer } from './TickTimerContext';

// info Gateway生命周期状态类型
type OpenClawGatewayState =
  | 'running'
  | 'stopped'
  | 'error'
  | 'starting'
  | 'reconnecting';

// info Gateway状态信息
type GatewayStatusInfo = {
  // info 生命周期状态
  state: OpenClawGatewayState;
  // info 网关端口
  port: number;
  // info 进程ID
  pid?: number;
  // info 错误信息
  error?: string;
};

// info OpenClaw状态上下文值类型
type OpenClawStatusContextValue = {
  // info Gateway状态
  gatewayState: OpenClawGatewayState;
  // info Gateway展示文案
  gatewayLabel: string;
  // info Gateway错误信息
  gatewayError: string | null;
  // info OpenClaw是否可用
  isOpenClawRunning: boolean;
  // info 刷新Gateway状态
  refreshGatewayStatus: () => Promise<void>;
};

// info Provider入参类型
type OpenClawStatusProviderProps = {
  children: ReactNode;
};

// info Gateway状态中文映射
const GATEWAY_STATE_LABEL: Record<OpenClawGatewayState, string> = {
  starting: '启动中',
  running: '已连接',
  stopped: '未启动',
  error: '错误',
  reconnecting: '重连中',
};

// info OpenClaw状态上下文
const OpenClawStatusContext = createContext<
  OpenClawStatusContextValue | undefined
>(undefined);

// info OpenClaw状态Provider
export const OpenClawStatusProvider = ({
  children,
}: OpenClawStatusProviderProps) => {
  // info Gateway状态（React state替代zustand store）
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatusInfo>({
    state: 'stopped',
    port: 18789,
  });

  // info Gateway状态请求
  const [, gatewayStatusFetch] = useOpenClawGatewayStatus();

  // info 统一定时器注册器
  const { register } = useTickTimer();

  // info Gateway状态刷新回调引用
  const refreshGatewayStatusRef = useRef<() => Promise<void>>(
    async () => {},
  );

  // info Gateway状态轮询回调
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
      // info 轮询失败时保留最近一次状态
    }
  }, [gatewayStatusFetch]);

  // info 同步Gateway状态刷新回调到ref
  useEffect(() => {
    refreshGatewayStatusRef.current = refreshGatewayStatus;
  }, [refreshGatewayStatus]);

  // info 注册Gateway共享轮询（每3秒一次）
  useEffect(() => {
    const unregister = register(
      'manage-openclaw-status',
      () => refreshGatewayStatusRef.current(),
      3,
    );
    return unregister;
  }, [register]);

  // info Gateway状态枚举
  const gatewayState = useMemo<OpenClawGatewayState>(() => {
    return gatewayStatus.state ?? 'stopped';
  }, [gatewayStatus.state]);

  // info OpenClaw是否可用
  const isOpenClawRunning = useMemo(() => {
    return gatewayState === 'running';
  }, [gatewayState]);

  // info Gateway展示文案
  const gatewayLabel = useMemo(() => {
    return GATEWAY_STATE_LABEL[gatewayState] ?? GATEWAY_STATE_LABEL.stopped;
  }, [gatewayState]);

  // info Gateway错误文案
  const gatewayError = useMemo(() => {
    return gatewayStatus.error ?? null;
  }, [gatewayStatus.error]);

  // info 上下文值
  const value = useMemo<OpenClawStatusContextValue>(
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
    <OpenClawStatusContext.Provider value={value}>
      {children}
    </OpenClawStatusContext.Provider>
  );
};

// info 获取OpenClaw状态上下文
export const useOpenClawStatus = (): OpenClawStatusContextValue => {
  const context = useContext(OpenClawStatusContext);
  if (!context) {
    throw new Error(
      'useOpenClawStatus must be used within a OpenClawStatusProvider',
    );
  }
  return context;
};

