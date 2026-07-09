import { useState, useCallback, useEffect } from 'react';

const URL_CACHE_KEY = 'ltc_download_page_url_cache';
const DEFAULT_URL = 'https://music.163.com/';

interface UseUrlCacheReturn {
  url: string;
  setUrl: (newUrl: string) => void;
  clearCache: () => void;
}

/**
 * 用于管理下载页面URL缓存的hook
 * 自动保存用户最后访问的URL到localStorage
 * 初次渲染时从缓存中恢复上次访问的URL
 */
export const useUrlCache = (): UseUrlCacheReturn => {
  // 从localStorage获取缓存的URL，如果没有则使用默认URL
  const getCachedUrl = useCallback((): string => {
    try {
      const cachedUrl = window.localStorage.getItem(URL_CACHE_KEY);
      return cachedUrl || DEFAULT_URL;
    } catch (error) {
      console.warn('Failed to read URL cache from localStorage:', error);
      return DEFAULT_URL;
    }
  }, []);

  const [url, setUrlState] = useState<string>(getCachedUrl);

  // 设置URL并缓存到localStorage
  const setUrl = useCallback((newUrl: string) => {
    try {
      setUrlState(newUrl);
      window.localStorage.setItem(URL_CACHE_KEY, newUrl);
    } catch (error) {
      console.warn('Failed to save URL cache to localStorage:', error);
      setUrlState(newUrl);
    }
  }, []);

  // 清除缓存
  const clearCache = useCallback(() => {
    try {
      window.localStorage.removeItem(URL_CACHE_KEY);
      setUrlState(DEFAULT_URL);
    } catch (error) {
      console.warn('Failed to clear URL cache from localStorage:', error);
      setUrlState(DEFAULT_URL);
    }
  }, []);

  // 组件卸载时保存当前URL到缓存
  useEffect(() => {
    return () => {
      try {
        window.localStorage.setItem(URL_CACHE_KEY, url);
      } catch (error) {
        console.warn('Failed to save URL cache on unmount:', error);
      }
    };
  }, [url]);

  return {
    url,
    setUrl,
    clearCache,
  };
};