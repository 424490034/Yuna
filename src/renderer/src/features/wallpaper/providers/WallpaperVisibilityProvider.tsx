import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { IpcMainKey } from '../../../consts/ipcRenderer';

// info 壁纸运行态上下文类型
type WallpaperVisibilityContextValue = {
  // info 是否处于挂起态（锁屏、息屏等场景）
  suspended: boolean;
};

// info 壁纸运行态上下文，默认非挂起
const WallpaperVisibilityContext = createContext<WallpaperVisibilityContextValue>(
  {
    suspended: false,
  },
);

// info Provider 入参类型
type WallpaperVisibilityProviderProps = {
  children: ReactNode;
};

// info 监听主进程下发的壁纸挂起/恢复通知
export const WallpaperVisibilityProvider: React.FC<
  WallpaperVisibilityProviderProps
> = ({ children }) => {
  // info 当前挂起状态
  const [suspended, setSuspended] = useState(false);

  // info 订阅主进程运行态通知，卸载时清理监听
  useEffect(() => {
    const off = window.electron?.ipcRenderer.on(
      IpcMainKey.WallpaperVisibilityChange,
      (arg) => {
        const next = Boolean((arg as unknown[] | undefined)?.[0]);
        setSuspended(next);
      },
    );

    return () => {
      off?.();
    };
  }, []);

  // info 稳定上下文值，避免无意义重渲染
  const value = useMemo<WallpaperVisibilityContextValue>(
    () => ({ suspended }),
    [suspended],
  );

  return (
    <WallpaperVisibilityContext.Provider value={value}>
      {children}
    </WallpaperVisibilityContext.Provider>
  );
};

// info 读取壁纸挂起状态
export const useWallpaperSuspended = (): boolean =>
  useContext(WallpaperVisibilityContext).suspended;
