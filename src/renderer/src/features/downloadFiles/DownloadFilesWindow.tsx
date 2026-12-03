import React, { useCallback } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import styled, { css } from 'styled-components';
import type { CSSProperties } from 'styled-components';
import { AllReducers } from '../../reducers';
import MoveSize from '../../components/MoveSize';
import { TotpVerifyGate } from '../../components/TotpVerify/TotpVerifyGate';
import { WindowWrapperConfigProvider } from '../../providers/windowWrapperConfig';
import { DownloadCenterNavProvider } from './providers/useDownloadCenterNav';
import { DownloadCommandProvider } from './commands/DownloadCommandProvider';
import { DownloaderGlobalStyle } from './styles/tokens';
import { Sidebar } from './components/Sidebar';
import { Content } from './layout/Content';
import { AddTaskDialog } from './components/AddTaskDialog';
import { WindowDropIngress } from './components/WindowDrop';
import { useI18n } from './i18n';
import { useDownloadAppearancePreferences } from './providers/DownloadAppearancePreferences';
import { DownloadOnboardingGate } from './onboarding';

/**
 * 下载中心窗口内容
 * 仅负责窗口外壳、全局样式与导航上下文组装
 */
export const DownloadFilesWindow = () => {
  // 下载窗口状态
  const wnapp = useSelector((state: AllReducers) => state.apps.downloadFlat);
  // 当前语言
  const { locale } = useI18n();
  // 外观偏好
  const { preferences } = useDownloadAppearancePreferences();
  // redux 派发器
  const dispatch = useDispatch();
  // 窗口容器标识
  const containerId = `${wnapp.icon}App`;
  // 拒绝免责声明后关闭下载中心窗口
  const handleDeclineOnboarding = useCallback(() => {
    dispatch({ type: wnapp.action, payload: 'close' });
  }, [dispatch, wnapp.action]);

  return (
    <Wrapper
      className="msfiles floatTab dpShad relative download-center-root"
      data-size={wnapp.size}
      data-max={wnapp.max}
      data-hide={wnapp.hide}
      data-theme={preferences.resolvedTheme}
      data-reduce-motion={preferences.reduceMotion ? 'true' : 'false'}
      data-speed-effect={preferences.speedEffect ? 'true' : 'false'}
      data-accent={preferences.accentColor}
      data-byte-units={preferences.byteUnits}
      data-date-display={preferences.dateDisplay}
      id={containerId}
      $dim={wnapp.size === 'cstm' ? (wnapp.dim ?? null) : null}
      $full={wnapp.size === 'full'}
      $z={wnapp.z}
    >
      {!wnapp.hide && (
        <>
          <MoveSize app={wnapp.action as string} />
          <TotpVerifyGate>
            <WindowWrapperConfigProvider id={containerId}>
              <DownloaderGlobalStyle />
              <DownloadOnboardingGate onDecline={handleDeclineOnboarding}>
                <DownloadCenterNavProvider>
                  <DownloadCommandProvider>
                    <WindowBody key={locale} className="download-center-root">
                      <Sidebar app={wnapp.action as string} size={wnapp.size} />
                      <Content action={wnapp.action as string} />
                      <AddTaskDialog />
                      <WindowDropIngress />
                    </WindowBody>
                  </DownloadCommandProvider>
                </DownloadCenterNavProvider>
              </DownloadOnboardingGate>
            </WindowWrapperConfigProvider>
          </TotpVerifyGate>
        </>
      )}
    </Wrapper>
  );
};

/** 窗口根元素属性 */
interface WrapperProps {
  /** 自定义窗口尺寸 */
  $dim: CSSProperties | null;
  /** 是否全屏 */
  $full: boolean;
  /** 窗口层级 */
  $z: number;
}

/** 将尺寸值转换为 CSS 长度 */
const toCssLength = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined) {
    return '';
  }
  return typeof value === 'number' ? `${value}px` : value;
};

/** 窗口根元素 */
const Wrapper = styled.div<WrapperProps>`
  display: flex;
  flex-direction: row;
  background: var(--dl-background);
  border-radius: ${(props) => (props.$full ? 0 : 12)}px;
  z-index: ${(props) => props.$z};

  ${(props) =>
    props.$dim
      ? css`
          width: ${toCssLength(props.$dim.width)};
          height: ${toCssLength(props.$dim.height)};
          top: ${toCssLength(props.$dim.top)};
          left: ${toCssLength(props.$dim.left)};
        `
      : null}
`;

/** 窗口内容根元素 */
const WindowBody = styled.div`
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-radius: inherit;
  background: var(--dl-background);
  color: var(--dl-foreground);
  font-family: 'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI',
    'Microsoft YaHei UI', Roboto, Helvetica, Arial, sans-serif;
  font-size: 14px;
`;
