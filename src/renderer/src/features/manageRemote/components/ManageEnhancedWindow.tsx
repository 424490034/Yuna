import React, { useCallback, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import styled from 'styled-components';
import { useDesktop } from '../providers';
import { IconPack } from '../../../components/Icon';
import {
  Close,
  Minus,
  FullScreen,
  HamburgerButton,
  Home,
  Shield,
  Dashboard,
  Box,
  DocDetail,
} from '@icon-park/react';
import { ManageIcon } from './ManageDock/ManageIcon';
import { MacContextMenuKeys } from '../consts/contextMenu';

// info 图标组件类型（使用@icon-park/react图标组件类型）
type IconComponent = typeof Home;

// info 侧边栏项类型
type SidebarItem = {
  // info 图标组件
  icon: IconComponent;
  // info 标签文字
  label: string;
  // info 是否激活
  active?: boolean;
};

// info 侧边栏分组类型
type SidebarSection = {
  // info 分组标题
  section: string;
  // info 分组内的项列表
  items: SidebarItem[];
};

// info 侧边栏条目（项或分组）
type SidebarEntry = SidebarItem | SidebarSection;

// info 判断是否为分组条目
const isSection = (entry: SidebarEntry): entry is SidebarSection =>
  'section' in entry;

// info 侧边栏配置
const sidebarConfig: Record<string, SidebarEntry[]> = {
  finder: [
    { icon: Home, label: '最近使用', active: true },
    { icon: DocDetail, label: '文档' },
    { icon: Box, label: '应用程序' },
    { icon: HamburgerButton, label: '桌面' },
  ],
  cleanmymac: [
    { icon: HamburgerButton, label: '智能扫描', active: true },
    {
      section: '清理',
      items: [
        { icon: DocDetail, label: '系统垃圾' },
        { icon: Box, label: '邮件附件' },
        { icon: HamburgerButton, label: '废纸篓' },
      ],
    },
    {
      section: '防护',
      items: [
        { icon: Shield, label: '恶意软件移除' },
        { icon: HamburgerButton, label: '隐私' },
      ],
    },
    {
      section: '加速',
      items: [
        { icon: Dashboard, label: '优化' },
        { icon: HamburgerButton, label: '维护' },
      ],
    },
  ],
};

// info 组件属性类型
interface ManageEnhancedWindowProps {
  // info 应用ID
  appId: string;
  // info 子组件内容
  children?: React.ReactNode;
}

// info 窗口容器样式
const WindowWrapper = styled(motion.div)`
  position: fixed;
  inset: 32px;
  border-radius: 16px;
  box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.25);
  overflow: hidden;
  background-color: var(--theme-bg-secondary, #f5f5f7);
  border: 1px solid var(--theme-border-primary, rgba(0, 0, 0, 0.1));
  color: var(--theme-text-primary, #333333);
`;

// info 标题栏样式
const TitleBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 24px;
  backdrop-filter: blur(8px);
  background-color: var(--theme-bg-primary, rgba(255, 255, 255, 0.8));
  border-bottom: 1px solid var(--theme-border-primary, rgba(0, 0, 0, 0.1));
`;

// info 交通灯按钮组
const TrafficLights = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 交通灯按钮样式
const TrafficButton = styled(motion.button)<{ $bgColor: string }>`
  width: 12px;
  height: 12px;
  border-radius: 50%;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
  transition: all 0.2s;
  background-color: ${(props) => props.$bgColor};
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  cursor: pointer;
`;

// info 窗口标题
const WindowTitle = styled.div`
  font-weight: 500;
  color: var(--theme-text-primary, #333333);
`;

// info 侧边栏容器
const Sidebar = styled(motion.div)`
  overflow: hidden;
  background-color: var(--theme-bg-tertiary, #ebebef);
  border-right: 1px solid var(--theme-border-primary, rgba(0, 0, 0, 0.1));
`;

// info 侧边栏内容
const SidebarContent = styled.div`
  padding: 16px;
`;

// info 分组标题
const SectionTitle = styled.div`
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-bottom: 8px;
  padding: 0 12px;
  color: var(--theme-text-secondary, #666666);
`;

// info 侧边栏按钮
const SidebarButton = styled.button<{ $active?: boolean }>`
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border-radius: 8px;
  transition: all 0.2s;
  background-color: ${(props) =>
    props.$active ? 'var(--theme-accent, #007aff)' : 'transparent'};
  color: ${(props) =>
    props.$active ? 'white' : 'var(--theme-text-primary, #333333)'};
  border: none;
  cursor: pointer;

  &:hover {
    background-color: ${(props) =>
      props.$active
        ? 'var(--theme-accent, #007aff)'
        : 'var(--theme-bg-primary, rgba(0, 0, 0, 0.05))'};
  }
`;

// info 侧边栏按钮文字
const SidebarLabel = styled.span`
  font-size: 14px;
  font-weight: 500;
`;

// info 主内容区域
const MainContent = styled.div`
  flex: 1;
  padding: 32px;
  overflow: auto;
`;

// info 窗口内容区域
const WindowBody = styled.div`
  display: flex;
  height: 100%;
`;

export const ManageEnhancedWindow = ({
  appId,
  children,
}: ManageEnhancedWindowProps) => {
  // info 桌面上下文
  const { apps, closeApp, minimizeApp } = useDesktop();
  // info 当前应用信息
  const app = useMemo(() => apps.find((a) => a.id === appId), [apps, appId]);
  // info 侧边栏展开状态
  const [sidebarOpen] = useState(true);

  // info 关闭窗口
  const handleClose = useCallback(() => closeApp(appId), [closeApp, appId]);
  // info 最小化窗口
  const handleMinimize = useCallback(
    () => minimizeApp(appId),
    [minimizeApp, appId],
  );

  // info 获取当前应用的侧边栏配置
  const currentSidebarItems = useMemo(
    () => sidebarConfig[appId] ?? sidebarConfig.finder,
    [appId],
  );

  // info 应用未运行或已最小化时不渲染
  if (!app || !app.isRunning || app.isMinimized) return null;

  return (
    <WindowWrapper
      initial={{ scale: 0.7, opacity: 0, y: 100 }}
      animate={{ scale: 1, opacity: 1, y: 0 }}
      exit={{ scale: 0.7, opacity: 0, y: 100 }}
      transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] as const }}
      style={{
        left: app.windowPosition?.x || 80,
        top: app.windowPosition?.y || 80,
        width: 'calc(100vw - 160px)',
        height: 'calc(100vh - 160px)',
      }}
      data-menu={MacContextMenuKeys.Window}
      data-lnk-path={appId}
    >
      <TitleBar>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <TrafficLights>
            <TrafficButton
              $bgColor="var(--theme-accent-red, #ff5f57)"
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={handleClose}
            >
              <IconPack Comp={Close} size={8} />
            </TrafficButton>
            <TrafficButton
              $bgColor="var(--theme-accent-yellow, #febc2e)"
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={handleMinimize}
            >
              <IconPack Comp={Minus} size={8} />
            </TrafficButton>
            <TrafficButton
              $bgColor="var(--theme-accent-green, #28c840)"
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
            >
              <IconPack Comp={FullScreen} size={8} />
            </TrafficButton>
          </TrafficLights>
          <WindowTitle>{app.name}</WindowTitle>
        </div>
      </TitleBar>
      <WindowBody>
        <Sidebar
          initial={false}
          animate={{ width: sidebarOpen ? 240 : 0 }}
          transition={{ duration: 0.3, ease: 'easeInOut' }}
        >
          <SidebarContent>
            {currentSidebarItems.map((entry, index) => (
              <div key={index}>
                {isSection(entry) ? (
                  <div style={{ marginTop: 16 }}>
                    <SectionTitle>{entry.section}</SectionTitle>
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      {entry.items.map((subItem, subIndex) => (
                        <SidebarButton key={subIndex}>
                          <IconPack Comp={subItem.icon} size={16} />
                          <SidebarLabel>{subItem.label}</SidebarLabel>
                        </SidebarButton>
                      ))}
                    </div>
                  </div>
                ) : (
                  <SidebarButton $active={entry.active}>
                    <IconPack
                      Comp={entry.icon}
                      size={16}
                      color={entry.active ? 'white' : undefined}
                    />
                    <SidebarLabel>{entry.label}</SidebarLabel>
                  </SidebarButton>
                )}
              </div>
            ))}
          </SidebarContent>
        </Sidebar>
        <MainContent>
          {children || (
            <div
              style={{
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div style={{ textAlign: 'center', maxWidth: 400 }}>
                <div
                  style={{
                    width: 128,
                    height: 128,
                    margin: '0 auto 24px',
                    borderRadius: 24,
                    boxShadow:
                      '0 25px 50px -12px rgba(0,0,0,0.25)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ManageIcon
                    className="dskIcon prtclk"
                    src={app.icon}
                    width={128}
                    menu="app"
                  />
                </div>
                <h1
                  style={{
                    fontSize: 30,
                    fontWeight: 700,
                    marginBottom: 12,
                    color: 'var(--theme-text-primary, #333333)',
                  }}
                >
                  欢迎使用 {app.name}
                </h1>
                <p
                  style={{
                    fontSize: 18,
                    color: 'var(--theme-text-secondary, #666666)',
                  }}
                >
                  从一次全面扫描开始。
                </p>
              </div>
            </div>
          )}
        </MainContent>
      </WindowBody>
    </WindowWrapper>
  );
};
