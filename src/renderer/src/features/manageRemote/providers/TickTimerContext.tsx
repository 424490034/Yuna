import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react';

// info 注册项结构
interface TickRegistration {
  // info 回调函数
  callback: () => void | Promise<void>;
  // info 触发间隔（秒）
  intervalSeconds: number;
}

// info 定时器上下文类型
interface TickTimerContextType {
  // info 注册定时回调，返回取消注册函数
  register: (
    id: string,
    callback: () => void | Promise<void>,
    intervalSeconds?: number,
  ) => () => void;
  // info 取消注册
  unregister: (id: string) => void;
}

// info 定时器上下文
const TickTimerContext = createContext<TickTimerContextType | undefined>(
  undefined,
);

// info 基础定时器间隔（毫秒）
const BASE_INTERVAL_MS = 1000;

// info TickTimerProvider属性
interface TickTimerProviderProps {
  children: ReactNode;
}

// info 定时器Provider
export const TickTimerProvider = ({
  children,
}: TickTimerProviderProps) => {
  // info 注册表引用，使用Map存储，key为唯一标识
  const registrationsRef = useRef<Map<string, TickRegistration>>(new Map());
  // info tick计数器引用
  const tickCountRef = useRef(0);

  // info 注册定时回调
  const register = useCallback(
    (
      id: string,
      callback: () => void | Promise<void>,
      intervalSeconds: number = 1,
    ) => {
      registrationsRef.current.set(id, { callback, intervalSeconds });
      // info 返回取消注册函数
      return () => {
        registrationsRef.current.delete(id);
      };
    },
    [],
  );

  // info 取消注册
  const unregister = useCallback((id: string) => {
    registrationsRef.current.delete(id);
  }, []);

  // info 挂载后启动唯一定时器
  useEffect(() => {
    const timer = setInterval(() => {
      tickCountRef.current += 1;
      const tick = tickCountRef.current;

      registrationsRef.current.forEach((registration: TickRegistration) => {
        if (tick % registration.intervalSeconds === 0) {
          try {
            registration.callback();
          } catch {
            // info 回调执行异常静默处理，不阻塞其他回调
          }
        }
      });
    }, BASE_INTERVAL_MS);

    return () => {
      clearInterval(timer);
    };
  }, []);

  // info 上下文值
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

// info 获取定时器上下文
export const useTickTimer = (): TickTimerContextType => {
  const context = useContext(TickTimerContext);
  if (context === undefined) {
    throw new Error('useTickTimer must be used within a TickTimerProvider');
  }
  return context;
};

