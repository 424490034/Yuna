/**
 * 引导页状态管理 Context
 * 用于在应用内控制引导页的显示/隐藏
 */
import { createContext, useContext, useState, useCallback, useMemo, ReactNode } from 'react';

/* 引导页上下文类型 */
interface WelcomeGuideContextType {
  /** 是否显示引导页 */
  showGuide: boolean;
  /** 打开引导页 */
  openGuide: () => void;
  /** 关闭引导页 */
  closeGuide: () => void;
}

/* 初始上下文值 */
const initialContext: WelcomeGuideContextType = {
  showGuide: false,
  openGuide: () => {},
  closeGuide: () => {},
};

/* 创建引导页上下文 */
const WelcomeGuideContext = createContext<WelcomeGuideContextType>(initialContext);

/* Provider 属性类型 */
interface WelcomeGuideProviderProps {
  children: ReactNode;
  /** 初始是否显示引导页 */
  initialShow?: boolean;
}

/**
 * 引导页状态管理 Provider
 * @param props - 组件属性
 * @returns Provider 组件
 */
export const WelcomeGuideProvider = ({
  children,
  initialShow = false,
}: WelcomeGuideProviderProps) => {
  const [showGuide, setShowGuide] = useState(initialShow);

  /* 打开引导页 */
  const openGuide = useCallback(() => {
    setShowGuide(true);
  }, []);

  /* 关闭引导页 */
  const closeGuide = useCallback(() => {
    setShowGuide(false);
  }, []);

  /* 上下文值 */
  const contextValue = useMemo<WelcomeGuideContextType>(
    () => ({
      showGuide,
      openGuide,
      closeGuide,
    }),
    [showGuide, openGuide, closeGuide]
  );

  return (
    <WelcomeGuideContext.Provider value={contextValue}>
      {children}
    </WelcomeGuideContext.Provider>
  );
};

/**
 * 获取引导页上下文的 Hook
 * @returns 引导页上下文值
 */
export const useWelcomeGuideContext = (): WelcomeGuideContextType => {
  const context = useContext(WelcomeGuideContext);
  return context;
};
