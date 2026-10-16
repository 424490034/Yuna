/**
 * 文件共享浏览器 — 移动端断点 Hook
 * 基于 matchMedia 判断当前视口是否为窄屏（≤ 768px）
 */
import { useEffect, useState } from 'react';

/** 移动端断点查询（视口宽度 ≤ 768px） */
const MOBILE_QUERY = '(max-width: 768px)';

/**
 * 读取当前是否命中移动端断点
 * @returns 是否处于移动端窄屏
 */
const getMatches = (): boolean => {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return false;
  }

  return window.matchMedia(MOBILE_QUERY).matches;
};

/**
 * 移动端断点 Hook
 * 监听视口变化并返回是否处于窄屏，用于布局在 Sider 与 Drawer 之间切换
 * @returns 是否为移动端窄屏
 */
export const useIsMobile = (): boolean => {
  const [isMobile, setIsMobile] = useState<boolean>(getMatches);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) {
      return;
    }

    const mql = window.matchMedia(MOBILE_QUERY);

    /** 视口跨断点时同步状态 */
    const handleChange = (event: MediaQueryListEvent) => {
      setIsMobile(event.matches);
    };

    setIsMobile(mql.matches);
    mql.addEventListener('change', handleChange);

    return () => {
      mql.removeEventListener('change', handleChange);
    };
  }, []);

  return isMobile;
};
