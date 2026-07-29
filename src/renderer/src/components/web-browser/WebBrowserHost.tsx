import { useRef, useEffect, useState, useCallback } from 'react';
import { ConfigProvider, theme } from 'antd';
import { hostApi } from '../../features/openclaw/lib/host-api';
import { WebBrowserAddressControl } from './WebBrowserAddressControl';
import { WebBrowserToolbar } from './WebBrowserToolbar';
import {
  WEB_BROWSER_INITIAL_URL,
  WEB_BROWSER_PARTITION,
} from '../../../../shared/openclaw/web-browser';

interface WebBrowserHostProps {
  tabId: string;
}

export const WebBrowserHost = ({ tabId }: WebBrowserHostProps) => {
  const webviewRef = useRef<Electron.WebviewTag>(null);
  const [currentUrl, setCurrentUrl] = useState(WEB_BROWSER_INITIAL_URL);
  const [isLoading, setIsLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);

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

  const handleNavigate = useCallback(
    async (url: string) => {
      await hostApi.webBrowser.navigate(tabId, url);
    },
    [tabId],
  );

  const handleGoBack = useCallback(() => webviewRef.current?.goBack(), []);
  const handleGoForward = useCallback(
    () => webviewRef.current?.goForward(),
    [],
  );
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

  return (
    <ConfigProvider theme={{ algorithm: theme.defaultAlgorithm }}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div
          style={{
            display: 'flex',
            padding: '4px 8px',
            gap: 4,
            borderBottom: '1px solid #e8e8e8',
            alignItems: 'center',
          }}
        >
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
          <WebBrowserAddressControl
            currentUrl={currentUrl}
            isLoading={isLoading}
            onNavigate={handleNavigate}
          />
        </div>
        {/* eslint-disable react/no-unknown-property */}
        <webview
          ref={webviewRef}
          src={WEB_BROWSER_INITIAL_URL}
          partition={WEB_BROWSER_PARTITION}
          allowpopups
          style={{ flex: 1, border: 'none', width: '100%' }}
        />
        {/* eslint-enable react/no-unknown-property */}
      </div>
    </ConfigProvider>
  );
};
