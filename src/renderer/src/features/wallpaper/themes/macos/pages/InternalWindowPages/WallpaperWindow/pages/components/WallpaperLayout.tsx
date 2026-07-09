import React from 'react';
import styled from 'styled-components';
import { InternalWindowSurface } from '../../../components/InternalWindowSurface';

interface WallpaperLayoutProps {
  header: React.ReactNode;
  content: React.ReactNode;
}

// info 壁纸窗口布局
export const WallpaperLayout: React.FC<WallpaperLayoutProps> = ({
  header,
  content,
}) => {
  return (
    <LayoutSurface variant="wallpaper">
      <HeaderWrap>{header}</HeaderWrap>
      <ContentWrap>{content}</ContentWrap>
    </LayoutSurface>
  );
};

const LayoutSurface = styled(InternalWindowSurface)`
  color: var(--theme-window-text-primary);
`;

const HeaderWrap = styled.div`
  flex-shrink: 0;
  padding: 20px 0 0;
`;

const ContentWrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;
`;
