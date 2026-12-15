import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  ReactNode,
} from 'react';
import { useWallpaperSuspended } from '../../../providers/WallpaperVisibilityProvider';

/* 注册项结构 */
interface TickRegistration {
  /* 回调函数 */
  callback: () => void | Promise<void>;
  /* 触发间隔（秒） */
  intervalSeconds: number;
}

/* 上下文类型 */
interface TickTimerContextType {
  /* 注册定时回调，返回取消注册函数 */
  register: (
    id: string,
    callback: () => void | Promise<void>,
    intervalSeconds?: number,
  ) => () => void;
  /* 取消注册 */
  unregister: (id: string) => void;
}

const TickTimerContext = createContext<TickTimerContextType | undefined>(
  undefined,
);

/* 基础定时器间隔（毫秒），取所有注册间隔的 GCD */
const BASE_INTERVAL_MS = 1000;

interface TickTimerProviderProps {
  children: ReactNode;
}

export const TickTimerProvider: React.FC<TickTimerProviderProps> = ({
  children,
}) => {
  /* 注册表引用，使用 Map 存储，key 为唯一标识 */
  const registrationsRef = useRef<Map<string, TickRegistration>>(new Map());
  /* tick 计数器引用 */
  const tickCountRef = useRef(0);
  /* 壁纸运行态挂起标记，挂起时暂停全部定时回调 */
  const suspended = useWallpaperSuspended();

  /* 注册定时回调 */
  const register = useCallback(
    (
      id: string,
      callback: () => void | Promise<void>,
      intervalSeconds: number = 1,
    ) => {
      registrationsRef.current.set(id, { callback, intervalSeconds });
      /* 返回取消注册函数 */
      return () => {
        registrationsRef.current.delete(id);
      };
    },
    [],
  );

  /* 取消注册 */
  const unregister = useCallback((id: string) => {
    registrationsRef.current.delete(id);
  }, []);

  /* 挂载后启动唯一定时器，壁纸挂起时停止并在恢复后重建 */
  useEffect(() => {
    if (suspended) {
      return undefined;
    }

    /* 恢复后重置 tick 相位，避免首次轮询间隔偏移 */
    tickCountRef.current = 0;
    const timer = setInterval(() => {
      tickCountRef.current += 1;
      const tick = tickCountRef.current;

      registrationsRef.current.forEach((registration: TickRegistration) => {
        if (tick % registration.intervalSeconds === 0) {
          try {
            registration.callback();
          } catch {
            /* 回调执行异常静默处理，不阻塞其他回调 */
          }
        }
      });
    }, BASE_INTERVAL_MS);

    return () => {
      clearInterval(timer);
    };
  }, [suspended]);

  const value: TickTimerContextType = useMemo(
    () => ({ register, unregister }),
    [register, unregister],
  );

  return (
    <TickTimerContext.Provider value={value}>
      {children}
    </TickTimerContext.Provider>
  );
};

/* 获取定时器注册机上下文 */
export const useTickTimer = (): TickTimerContextType => {
  const context = useContext(TickTimerContext);
  if (context === undefined) {
    throw new Error('useTickTimer must be used within a TickTimerProvider');
  }
  return context;
};
