import { useState, useEffect, useCallback } from 'react';

/**
 * 设备类型检测结果
 */
export interface DeviceDetectResult {
  /** info 是否为移动端设备 */
  isMobile: boolean;
}

// info 移动端 User-Agent 关键词
const MOBILE_UA_KEYWORDS = [
  'Android',
  'iPhone',
  'iPad',
  'iPod',
  'Windows Phone',
  'Mobile',
  'Opera Mini',
  'IEMobile',
];

// info 小屏断点（像素），小于此宽度判定为移动端布局
const MOBILE_BREAKPOINT_PX = 768;

/**
 * 检测当前设备是否为移动端
 * 综合 User-Agent 和视口宽度判断，并监听窗口变化
 */
export const useDeviceDetect = (): DeviceDetectResult => {
  // info 初始检测
  const checkIsMobile = useCallback(() => {
    if (typeof navigator === 'undefined' || typeof window === 'undefined') {
      return false;
    }

    // info User-Agent 检测
    const ua = navigator.userAgent;
    const isMobileUA = MOBILE_UA_KEYWORDS.some((keyword) =>
      ua.includes(keyword),
    );

    // info 视口宽度检测（平板横屏可能较宽，但 UA 已覆盖）
    const isNarrowViewport = window.innerWidth < MOBILE_BREAKPOINT_PX;

    return isMobileUA || isNarrowViewport;
  }, []);

  const [isMobile, setIsMobile] = useState<boolean>(checkIsMobile);

  // info 监听窗口变化动态更新设备类型
  useEffect(() => {
    const handleResize = () => {
      setIsMobile(checkIsMobile());
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [checkIsMobile]);

  return { isMobile };
};
