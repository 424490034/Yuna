/**
 * Main Layout 组件
 * 顶部 TitleBar，下方 Sidebar + 内容区域
 * 使用 styled-components 和 antd Design Token
 */
import type { ReactNode } from 'react';
import { Sidebar } from './Sidebar';
import { TitleBar } from './TitleBar';
import {
  LayoutContainer,
  ContentWrapper,
  MainContent,
} from './MainLayoutStyles';
import { useSettingsStore } from '../../stores/settings';

/* MainLayout 组件属性 */
interface MainLayoutProps {
  children?: ReactNode;
  onNavigate?: (page: string) => void;
  activePage?: string;
}

/* 主布局组件 */
export function MainLayout({
  children,
  onNavigate,
  activePage,
}: MainLayoutProps) {
  const { sidebarCollapsed } = useSettingsStore();

  return (
    <LayoutContainer>
      <TitleBar />
      <ContentWrapper>
        <Sidebar
          activeTab={activePage || ''}
          onTabChange={onNavigate || (() => {})}
          collapsed={sidebarCollapsed}
        />
        <MainContent>{children}</MainContent>
      </ContentWrapper>
    </LayoutContainer>
  );
}
