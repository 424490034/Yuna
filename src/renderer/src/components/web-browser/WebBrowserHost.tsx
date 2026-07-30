import { useRef, useEffect, useState, useCallback, useLayoutEffect } from 'react';
import { ConfigProvider, theme } from 'antd';
import { CloseOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { hostApi } from '../../features/openclaw/lib/host-api';
import { WebBrowserAddressControl } from './WebBrowserAddressControl';
import { WebBrowserToolbar } from './WebBrowserToolbar';
import { useArtifactPanelStore } from '../../features/openclaw/stores/artifact-panel';
import { useChatStore } from '../../features/openclaw/stores/chat';
import {
  WEB_BROWSER_INITIAL_URL,
  WEB_BROWSER_PARTITION,
} from '../../../../shared/openclaw/web-browser';

/* ============ 样式组件 ============ */

/** 覆盖层容器 - 固定定位在锚点位置 */
const HostContainer = styled.div<{ $left: number; $top: number; $width: number; $height: number }>`
  position: fixed;
  left: ${({ $left }) => $left}px;
  top: ${({ $top }) => $top}px;
  width: ${({ $width }) => $width}px;
  height: ${({ $height }) => $height}px;
  display: flex;
  flex-direction: column;
  background: #fff;
  border: 1px solid #e8e8e8;
  border-radius: 8px;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.12);
  z-index: 1050;
  overflow: hidden;
`;

/** 顶部工具栏 */
const HostHeader = styled.div`
  display: flex;
  align-items: center;
  padding: 4px 8px;
  gap: 4px;
  border-bottom: 1px solid #e8e8e8;
  flex-shrink: 0;
`;

/** 地址栏包装 */
const AddressBarWrapper = styled.div`
  flex: 1;
  min-width: 0;
`;

/** 关闭按钮 */
const CloseButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #999;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.15s ease, color 0.15s ease;

  &:hover {
    background: #f0f0f0;
    color: #333;
  }
`;

/* ============ 几何计算 ============ */

interface HostGeometry {
  left: number;
  top: number;
  width: number;
  height: number;
}

function readGeometry(anchor: HTMLElement): HostGeometry | null {
  if (!anchor.isConnected) return null;
  const bounds = anchor.getBoundingClientRect();
  if (bounds.width <= 0 || bounds.height <= 0) return null;
  return {
    left: bounds.left,
    top: bounds.top,
    width: bounds.width,
    height: bounds.height,
  };
}

/* ============ WebBrowserHost 组件 ============ */

export const WebBrowserHost = () => {
  const webBrowserOpen = useArtifactPanelStore((s) => s.webBrowserOpen);
  const webBrowserNavigation = useArtifactPanelStore((s) => s.webBrowserNavigation);
  const anchor = useArtifactPanelStore((s) => s.webBrowserAnchor);
  const closeWebBrowser = useArtifactPanelStore((s) => s.closeWebBrowser);
  const currentSessionKey = useChatStore((s) => s.currentSessionKey);

  const webviewRef = useRef<Electron.WebviewTag>(null);
  const [currentUrl, setCurrentUrl] = useState(WEB_BROWSER_INITIAL_URL);
  const [isLoading, setIsLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [geometry, setGeometry] = useState<HostGeometry | null>(null);
  const handledNavigationIdRef = useRef(0);

  /* 获取当前有效的 tabId */
  const tabId = currentSessionKey || 'web-browser';

  /* 测量锚点几何位置 */
  useLayoutEffect(() => {
    if (!anchor || !webBrowserOpen) {
      setGeometry(null);
      return;
    }

    let animationFrame: number | null = null;
    const measure = () => setGeometry(readGeometry(anchor));
    const scheduleMeasure = () => {
      if (animationFrame !== null) return;
      animationFrame = window.requestAnimationFrame(() => {
        animationFrame = null;
        measure();
      });
    };

    measure();
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(anchor);
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, true);
    window.visualViewport?.addEventListener('resize', scheduleMeasure);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
      window.visualViewport?.removeEventListener('resize', scheduleMeasure);
      if (animationFrame !== null) window.cancelAnimationFrame(animationFrame);
    };
  }, [anchor, webBrowserOpen]);

  /* 处理导航请求 */
  useEffect(() => {
    const request = webBrowserNavigation;
    const webview = webviewRef.current;
    if (!request || !webview || request.id <= handledNavigationIdRef.current) return;
    handledNavigationIdRef.current = request.id;
    setCurrentUrl(request.url);
    void hostApi.webBrowser.navigate(tabId, request.url);
  }, [webBrowserNavigation, tabId]);

  /* 绑定 webview 事件 */
  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) return;

    const handleStart = () => setIsLoading(true);
    const handleStop = () => setIsLoading(false);
    const handleUrlChange = (e: { url: string }) => setCurrentUrl(e.url);
    const handleNavState = (e: {
      canGoBack: boolean;
      canGoForward: boolean;
    }) => {
      setCanGoBack(e.canGoBack);
      setCanGoForward(e.canGoForward);
    };

    webview.addEventListener('did-start-loading', handleStart);
    webview.addEventListener('did-stop-loading', handleStop);
    webview.addEventListener('did-navigate', handleUrlChange);
    webview.addEventListener('did-navigate-in-page', handleUrlChange);
    webview.addEventListener(
      'did-navigate',
      handleNavState as unknown as EventListener,
    );
    webview.addEventListener(
      'did-navigate-in-page',
      handleNavState as unknown as EventListener,
    );

    return () => {
      webview.removeEventListener('did-start-loading', handleStart);
      webview.removeEventListener('did-stop-loading', handleStop);
      webview.removeEventListener('did-navigate', handleUrlChange);
      webview.removeEventListener('did-navigate-in-page', handleUrlChange);
      webview.removeEventListener(
        'did-navigate',
        handleNavState as unknown as EventListener,
      );
      webview.removeEventListener(
        'did-navigate-in-page',
        handleNavState as unknown as EventListener,
      );
    };
  }, []);

  /* 导航回调 */
  const handleNavigate = useCallback(
    async (url: string) => {
      setCurrentUrl(url);
      await hostApi.webBrowser.navigate(tabId, url);
    },
    [tabId],
  );

  const handleGoBack = useCallback(() => webviewRef.current?.goBack(), []);
  const handleGoForward = useCallback(() => webviewRef.current?.goForward(), []);
  const handleRefresh = useCallback(() => webviewRef.current?.reload(), []);
  const handleClearCookies = useCallback(async () => {
    await hostApi.webBrowser.clearCookies(tabId);
  }, [tabId]);
  const handleClearSiteData = useCallback(async () => {
    await hostApi.webBrowser.clearSiteData(tabId);
  }, [tabId]);
  const handleOpenExternal = useCallback(async () => {
    await hostApi.webBrowser.openExternal(currentUrl);
  }, [currentUrl]);

  if (!webBrowserOpen || !geometry) return null;

  return (
    <ConfigProvider theme={{ algorithm: theme.defaultAlgorithm }}>
      <HostContainer
        $left={geometry.left}
        $top={geometry.top}
        $width={geometry.width}
        $height={geometry.height}
      >
        <HostHeader>
          <WebBrowserToolbar
            canGoBack={canGoBack}
            canGoForward={canGoForward}
            isLoading={isLoading}
            currentUrl={currentUrl}
            onGoBack={handleGoBack}
            onGoForward={handleGoForward}
            onRefresh={handleRefresh}
            onClearCookies={handleClearCookies}
            onClearSiteData={handleClearSiteData}
            onOpenExternal={handleOpenExternal}
          />
          <AddressBarWrapper>
            <WebBrowserAddressControl
              currentUrl={currentUrl}
              isLoading={isLoading}
              onNavigate={handleNavigate}
            />
          </AddressBarWrapper>
          <CloseButton
            type="button"
            onClick={closeWebBrowser}
            title="关闭浏览器"
            aria-label="关闭内置浏览器"
          >
            <CloseOutlined aria-hidden="true" style={{ fontSize: 12 }} />
          </CloseButton>
        </HostHeader>
        {/* eslint-disable react/no-unknown-property */}
        <webview
          ref={webviewRef}
          src={WEB_BROWSER_INITIAL_URL}
          partition={WEB_BROWSER_PARTITION}
          allowpopups
          style={{ flex: 1, border: 'none', width: '100%' }}
        />
        {/* eslint-enable react/no-unknown-property */}
      </HostContainer>
    </ConfigProvider>
  );
};