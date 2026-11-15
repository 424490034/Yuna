import React from 'react';
import { useSelector } from 'react-redux';
import styled from 'styled-components';
import { AllReducers } from '../../reducers';
import MoveSize from '../../components/MoveSize';
import { TotpVerifyGate } from '../../components/TotpVerify/TotpVerifyGate';
import { WindowWrapperConfigProvider } from '../../providers/windowWrapperConfig';
import { DownloadCenterNavProvider } from './providers/useDownloadCenterNav';
import { DownloaderGlobalStyle } from './styles/tokens';
import { Sidebar } from './components/Sidebar';
import { Content } from './layout/Content';
import { AddTaskDialog } from './components/AddTaskDialog';
import { WindowDropIngress } from './components/WindowDrop';
import { DownloadI18nProvider, useI18n } from './i18n';

/**
 * 下载中心窗口页面
 * 负责国际化上下文与窗口内容组装
 */
export const DownloadFilesPage = () => (
  <DownloadI18nProvider>
    <DownloadFilesWindow />
  </DownloadI18nProvider>
);

/**
 * 下载中心窗口内容
 * 仅负责窗口外壳、全局样式与导航上下文组装
 */
const DownloadFilesWindow = () => {
  // 下载窗口状态
  const wnapp = useSelector((state: AllReducers) => state.apps.downloadFlat);
  // 当前语言
  const { locale } = useI18n();
  // 窗口容器标识
  const containerId = `${wnapp.icon}App`;

  return (
    <Wrapper
      className="msfiles floatTab dpShad relative download-center-root"
      data-size={wnapp.size}
      data-max={wnapp.max}
      data-hide={wnapp.hide}
      id={containerId}
      style={{
        ...(wnapp.size === 'cstm' ? wnapp.dim : null),
        borderRadius: wnapp.size === 'full' ? 0 : 12,
        zIndex: wnapp.z,
      }}
    >
      {!wnapp.hide && (
        <>
          <MoveSize app={wnapp.action as string} />
          <TotpVerifyGate>
            <WindowWrapperConfigProvider id={containerId}>
              <DownloadCenterNavProvider>
                <DownloaderGlobalStyle />
                <WindowBody key={locale} className="download-center-root">
                  <Sidebar app={wnapp.action as string} size={wnapp.size} />
                  <Content action={wnapp.action as string} />
                  <AddTaskDialog />
                  <WindowDropIngress />
                </WindowBody>
              </DownloadCenterNavProvider>
            </WindowWrapperConfigProvider>
          </TotpVerifyGate>
        </>
      )}
    </Wrapper>
  );
};

/** 窗口根元素 */
const Wrapper = styled.div`
  display: flex;
  flex-direction: row;
  background: var(--dl-background);
  overflow: hidden;
`;

/** 窗口内容根元素 */
const WindowBody = styled.div`
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: var(--dl-background);
  color: var(--dl-foreground);
  font-family: 'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI',
    'Microsoft YaHei UI', Roboto, Helvetica, Arial, sans-serif;
  font-size: 14px;
`;
