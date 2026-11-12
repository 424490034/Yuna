import React, { useMemo } from 'react';
import { useResizeDetector } from 'react-resize-detector';
import styled from 'styled-components';
import { WinContentWrapper } from '../../../components/winContentWrapper';
import { WindowWrapperConfigProvider } from '../../../providers/windowWrapperConfig';
import { useDownloadCenterNav } from '../providers/useDownloadCenterNav';
import { DashboardPage } from '../pages/Dashboard';
import { DownloadsPage } from '../pages/Downloads';
import { TrackersPage } from '../pages/Trackers';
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

  // 当前页面
  const page = useMemo(() => {
    switch (navKey) {
      case 'dashboard':
        return <DashboardPage />;
      case 'trackers':
        return <TrackersPage />;
      case 'settings':
        return <SettingsPage />;
      case 'notifications':
        return <NotificationsPage />;
      case 'downloads':
      default:
        return <DownloadsPage />;
    }
  }, [navKey]);

  return (
    <Container>
      <Wrapper
        action={action}
        customRef={ref}
        id={WrapperID}
        className="windowScreen wnstore"
      >
        <WindowWrapperConfigProvider id={WrapperID} width={width} height={height}>
          {page}
        </WindowWrapperConfigProvider>
      </Wrapper>
    </Container>
  );
};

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
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  background: transparent;
`;
