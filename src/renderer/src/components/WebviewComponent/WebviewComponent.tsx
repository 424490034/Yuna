/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from 'react';
import {
  useRef,
  useEffect,
  forwardRef,
  useImperativeHandle,
  useCallback,
} from 'react';
import styled from 'styled-components';
import { Color } from '../../styles/Color';

interface WebviewComponentProps {
  url: string;
  isTyping: boolean;
  hist: string[];
  isVisible: boolean;
  onUrlChange?: (url: string) => void;
  onLoadingChange?: (loading: boolean) => void;
  interceptNewWindow?: boolean;
}

export interface WebviewComponentRef {
  openDevTools: () => void;
  reload: () => void;
}

// 定义webview元素类型
interface WebviewElement extends HTMLElement {
  src: string;
  setZoomLevel?: (level: number) => void;
  openDevTools?: () => void;
}

let zoomLevel = 0;

// 定义滚轮事件处理函数
const handleWheel = (event: WheelEvent) => {
  const webview = document.getElementById(
    'ltc-webview',
  ) as WebviewElement | null;

  if (event.ctrlKey && webview) {
    if (event.deltaY < 0) {
      zoomLevel += 0.1;
    } else {
      zoomLevel -= 0.1;
    }

    // 设置 webview 的缩放级别
    if (webview.setZoomLevel) webview.setZoomLevel(zoomLevel);
  }
};

const WebviewWrapper = styled.div`
  flex: 1;
  overflow: hidden;
  background: ${Color.BackgroundPrimary};
  width: 100%;
  height: 100%;
  position: relative;
`;

export const WebviewComponent = forwardRef<
  WebviewComponentRef,
  WebviewComponentProps
>(
  (
    {
      url,
      isTyping,
      hist,
      isVisible,
      onUrlChange,
      onLoadingChange,
      interceptNewWindow,
    },
    ref,
  ) => {
    const webviewContainerRef = useRef<HTMLDivElement>(null);
    const webviewElementRef = useRef<WebviewElement | null>(null);
    const lastEmittedUrlRef = useRef<string>('');
    const urlChangeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
      null,
    );

    const safeEmitLoading = useCallback(
      (loading: boolean) => {
        try {
          onLoadingChange?.(loading);
        } catch (_) {
          // ignore
        }
      },
      [onLoadingChange],
    );

    const openDevTools = useCallback(() => {
      const webview =
        webviewElementRef.current ||
        (document.getElementById('ltc-webview') as WebviewElement | null);
      (webview as unknown as { openDevTools: () => void })?.openDevTools();
    }, []);

    const reload = useCallback(() => {
      const webview =
        webviewElementRef.current ||
        (document.getElementById('ltc-webview') as WebviewElement | null);
      (webview as unknown as { reload: () => void })?.reload();
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        openDevTools,
        reload,
      }),
      [openDevTools, reload],
    );

    // 创建和管理webview（仅创建一次），并注册事件监听
    useEffect(() => {
      const container = webviewContainerRef.current;
      if (!container || !isVisible) return;

      let webview = webviewElementRef.current;

      // 创建 webview（仅当不存在时）
      if (!webview) {
        webview = document.createElement('webview') as WebviewElement;
        webview.id = 'ltc-webview';
        webview.setAttribute('webpreferences', '');
        webview.setAttribute('title', 'site');
        webview.setAttribute(
          'useragent',
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 YunaPlatform',
        );
        webview.style.width = '100%';
        webview.style.height = '100%';
        webview.style.border = 'none';

        container.innerHTML = '';
        container.appendChild(webview);
        webviewElementRef.current = webview;
      }

      // allowpopups 根据拦截开关动态设置
      if (interceptNewWindow) {
        webview.setAttribute('allowpopups', '');
      } else {
        webview.removeAttribute('allowpopups');
      }

      // 统一的防抖触发器，仅在最终稳定的 URL 变更时回调
      const scheduleEmit = (nextUrl: string | undefined) => {
        if (!nextUrl) return;
        if (urlChangeTimerRef.current) clearTimeout(urlChangeTimerRef.current);
        urlChangeTimerRef.current = setTimeout(() => {
          if (nextUrl !== lastEmittedUrlRef.current) {
            lastEmittedUrlRef.current = nextUrl;
            try {
              onUrlChange?.(nextUrl);
            } catch (_) {
              // ignore
            }
          }
        }, 200);
      };

      const handleDidNavigate = (_e: any, newUrl?: string) => {
        const finalUrl =
          typeof newUrl === 'string'
            ? newUrl
            : (webview as any).getURL?.() || webview.src;
        scheduleEmit(finalUrl);
      };

      const handleDidNavigateInPage = (_e: any, details?: { url: string }) => {
        const finalUrl =
          details?.url || (webview as any).getURL?.() || webview.src;
        scheduleEmit(finalUrl);
      };

      const handleNewWindow = (event: any) => {
        // 拦截新窗口，改为当前 webview 打开，并上报最终 URL
        if (event && event.url) {
          event.preventDefault?.();
          webview.src = event.url;
          safeEmitLoading(true);
          scheduleEmit(event.url);
        }
      };

      const handleDidStartLoading = () => {
        safeEmitLoading(true);
      };

      const handleDidStopLoading = () => {
        safeEmitLoading(false);
      };

      // ERR_ABORTED(-3) 是正常导航中止，仅结束加载状态
      // webview did-fail-load 回调签名: (event, errorCode, errorDescription, validatedURL)
      const handleDidFailLoad = (...args: unknown[]) => {
        const errorCode = (args[1] as number) ?? 0;

        if (errorCode === -3) {
          safeEmitLoading(false);
          return;
        }

        safeEmitLoading(false);
      };

      // 注册精简后的事件（避免中间态重复：移除 will-navigate / did-redirect-navigation）
      webview.addEventListener('did-navigate', handleDidNavigate);
      webview.addEventListener('did-navigate-in-page', handleDidNavigateInPage);
      webview.addEventListener('new-window', handleNewWindow);
      webview.addEventListener('did-start-loading', handleDidStartLoading);
      webview.addEventListener('did-stop-loading', handleDidStopLoading);
      webview.addEventListener('did-fail-load', handleDidFailLoad);

      return () => {
        webview.removeEventListener('did-navigate', handleDidNavigate);
        webview.removeEventListener(
          'did-navigate-in-page',
          handleDidNavigateInPage,
        );
        webview.removeEventListener('new-window', handleNewWindow);
        webview.removeEventListener('did-start-loading', handleDidStartLoading);
        webview.removeEventListener('did-stop-loading', handleDidStopLoading);
        webview.removeEventListener('did-fail-load', handleDidFailLoad);
        if (urlChangeTimerRef.current) {
          clearTimeout(urlChangeTimerRef.current);
          urlChangeTimerRef.current = null;
        }
      };
    }, [isVisible, interceptNewWindow, onUrlChange, safeEmitLoading]);

    // 独立的 src 更新效果：避免因为 url 改变而重建 webview
    useEffect(() => {
      const webview = webviewElementRef.current;
      if (!webview || !isVisible) return;
      const nextUrl = !isTyping ? url : hist[0];
      if (!nextUrl) return;
      if (webview.src !== nextUrl) {
        safeEmitLoading(true);
        webview.src = nextUrl;
      }
    }, [url, isTyping, hist, isVisible, safeEmitLoading]);

    // 滚轮缩放仅在可见时监听
    useEffect(() => {
      if (!isVisible) return;
      document.body.addEventListener('wheel', handleWheel);
      return () => {
        document.body.removeEventListener('wheel', handleWheel);
      };
    }, [isVisible]);

    return (
      <WebviewWrapper>
        <div ref={webviewContainerRef} className="w-full h-full" />
      </WebviewWrapper>
    );
  },
);

WebviewComponent.displayName = 'WebviewComponent';
