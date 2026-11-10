import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';

// info 快捷键草稿收集器：提交组件内部未保存的快捷键修改
export type DraftCollector = () => Promise<void>;

// info 快捷键草稿上下文值
type WallpaperShortcutDraftContextValue = {
  // info 注册草稿收集器，返回注销函数
  register: (collector: DraftCollector) => () => void;
  // info 统一提交全部已注册草稿
  submitAll: () => Promise<void>;
};

// info 默认空实现，避免组件脱离 Provider 时崩溃
const InitialContextValue: WallpaperShortcutDraftContextValue = {
  register: () => () => {},
  submitAll: async () => {},
};

// info 快捷键草稿上下文
const WallpaperShortcutDraftContext =
  createContext<WallpaperShortcutDraftContextValue>(InitialContextValue);

// info 快捷键草稿 Provider Props
type WallpaperShortcutDraftProviderProps = {
  // info 子节点
  children: React.ReactNode;
  // info 向上暴露统一提交函数
  onReady?: (submitAll: () => Promise<void>) => void;
};

// info 快捷键草稿 Provider：汇聚行内草稿并提供统一提交入口
export const WallpaperShortcutDraftProvider: React.FC<
  WallpaperShortcutDraftProviderProps
> = ({ children, onReady }) => {
  // info 已注册草稿收集器集合
  const collectorsRef = useRef<Set<DraftCollector>>(new Set());

  // info 注册草稿收集器
  const register = useCallback((collector: DraftCollector) => {
    collectorsRef.current.add(collector);

    return () => {
      collectorsRef.current.delete(collector);
    };
  }, []);

  // info 统一提交全部草稿
  const submitAll = useCallback(async () => {
    const collectors = Array.from(collectorsRef.current);
    await Promise.all(collectors.map((collector) => collector()));
  }, []);

  // info 将统一提交函数暴露给父级
  useEffect(() => {
    onReady?.(submitAll);

    return () => {
      onReady?.(async () => {});
    };
  }, [onReady, submitAll]);

  // info 上下文值保持稳定引用
  const contextValue = useMemo(
    () => ({ register, submitAll }),
    [register, submitAll],
  );

  return (
    <WallpaperShortcutDraftContext.Provider value={contextValue}>
      {children}
    </WallpaperShortcutDraftContext.Provider>
  );
};

// info 读取快捷键草稿上下文
export const useWallpaperShortcutDraft = () =>
  useContext(WallpaperShortcutDraftContext);
