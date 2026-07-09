import React from 'react';
import styled from 'styled-components';

// info 布局组件属性
interface WallpaperLayoutProps {
  // info 头部内容
  header: React.ReactNode;
  // info 主体内容
  content: React.ReactNode;
}

// info 壁纸画廊布局壳组件
export const WallpaperLayout: React.FC<WallpaperLayoutProps> = ({
  header,
  content,
}) => {
  return (
    <LayoutSurface>
      <HeaderWrap>{header}</HeaderWrap>
      <ContentWrap>{content}</ContentWrap>
    </LayoutSurface>
  );
};

// info 布局外层容器
const LayoutSurface = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  color: var(--theme-window-text-primary, #333);
`;

// info 头部容器
const HeaderWrap = styled.div`
  flex-shrink: 0;
  padding: 20px 0 0;
`;

// info 内容容器
const ContentWrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;
`;
