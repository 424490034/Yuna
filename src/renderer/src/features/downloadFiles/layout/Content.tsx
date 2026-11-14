import React, { useEffect, useState } from 'react';
import { useResizeDetector } from 'react-resize-detector';
import styled from 'styled-components';
import { WinContentWrapper } from '../../../components/winContentWrapper';
import { WindowWrapperConfigProvider } from '../../../providers/windowWrapperConfig';
import { useDownloadCenterNav } from '../providers/useDownloadCenterNav';
import { PageErrorBoundary } from '../components/Shell/PageErrorBoundary';
import { DashboardPage } from '../pages/Dashboard';
import { DownloadsPage } from '../pages/Downloads';
import { CreateTorrentPage } from '../pages/CreateTorrent';
import { LegacyImportPage } from '../pages/LegacyImport';
import { PluginsPage } from '../pages/Plugins';
import { TrackersPage } from '../pages/Trackers';
import { IntegrationPage } from '../pages/Integration';
import { SettingsPage } from '../pages/Settings';
import { NotificationsPage } from '../pages/Notifications';

/** 内容区容器标识 */
const WrapperID = 'download-center-content';

/** 内容区属性 */
interface ContentProps {
  /** 窗口动作 */
  action: string;
}

/**
 * 下载中心内容区
 * 根据导航键渲染对应页面
 * @param props 内容区属性
 * @returns 内容区元素
 */
export const Content: React.FC<ContentProps> = ({ action }: ContentProps) => {
  const { width, height, ref } = useResizeDetector();
  const { navKey } = useDownloadCenterNav();
  // 已访问页面，切换时保留状态
  const [visited, setVisited] = useState<Set<string>>(
    () => new Set(['downloads']),
  );

  // 记录已访问页面
  useEffect(() => {
    setVisited((prev) => {
      if (prev.has(navKey)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(navKey);
      return next;
    });
  }, [navKey]);

  // 页面定义
  const pages: Array<{ key: string; node: React.ReactNode }> = [
    { key: 'dashboard', node: <DashboardPage /> },
    { key: 'downloads', node: <DownloadsPage /> },
    { key: 'createTorrent', node: <CreateTorrentPage /> },
    { key: 'legacyImport', node: <LegacyImportPage /> },
    { key: 'plugins', node: <PluginsPage /> },
    { key: 'trackers', node: <TrackersPage /> },
    { key: 'integration', node: <IntegrationPage /> },
    { key: 'settings', node: <SettingsPage /> },
    { key: 'notifications', node: <NotificationsPage /> },
  ];

  return (
    <Container>
      <Wrapper
        action={action}
        customRef={ref}
        id={WrapperID}
        className="windowScreen wnstore"
      >
        <WindowWrapperConfigProvider id={WrapperID} width={width} height={height}>
          {pages.map((item) => (
            <Pane key={item.key} $visible={navKey === item.key}>
              <PageErrorBoundary>
                {visited.has(item.key) ? item.node : null}
              </PageErrorBoundary>
            </Pane>
          ))}
        </WindowWrapperConfigProvider>
      </Wrapper>
    </Container>
  );
};

/** 页面容器，隐藏但保留状态 */
const Pane = styled.div<{ $visible: boolean }>`
  display: ${(props) => (props.$visible ? 'flex' : 'none')};
  flex: 1;
  width: 100%;
  min-width: 0;
  min-height: 0;
`;

/** 内容区根元素 */
const Container = styled.div`
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--dl-background);
`;

/** 内容区滚动容器 */
const Wrapper = styled(WinContentWrapper)`
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: transparent;
`;
