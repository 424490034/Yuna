import { localized, t } from '../../i18n';
import React, { useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { useDispatch } from 'react-redux';
import {
  Bell,
  Cable,
  Download,
  FilePlus2,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Puzzle,
  RadioTower,
  Settings,
  Square,
  Minus,
  X,
} from 'lucide-react';
import { useWindowDrag } from '../../../../hooks/useWindowDrag';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import type { DownloadCenterNavKey } from '../../providers/useDownloadCenterNav';
import { useQueryNotifications } from '../../../../apis/aria2/downloader';
import { useLoadPreferences } from '../../../../apis/aria2/app';
import { IpcMainKey } from '../../../../consts/ipcRenderer';
import { DownloaderTheme } from '../../styles/tokens';
import { DownloaderTooltip } from '../ui/Menu';

/** 导航项定义 */
interface NavItem {
  /** 页面键 */
  key: DownloadCenterNavKey;
  /** 文案 */
  label: string;
  /** 图标 */
  icon: React.ReactNode;
}

/** 主导航项 */
const NAV_ITEMS: NavItem[] = localized([
  { key: 'dashboard', label: "Dashboard", icon: <LayoutDashboard /> },
  { key: 'downloads', label: "Download", icon: <Download /> },
  { key: 'createTorrent', label: "Create torrent", icon: <FilePlus2 /> },
  { key: 'plugins', label: "Plugins", icon: <Puzzle /> },
  { key: 'trackers', label: 'Trackers', icon: <RadioTower /> },
  { key: 'integration', label: "Extension integration", icon: <Cable /> },
  { key: 'settings', label: "Settings", icon: <Settings /> },
]);

/** 侧栏根元素 */
const Root = styled.aside<{ $collapsed: boolean }>`
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  width: ${(props) =>
    props.$collapsed
      ? DownloaderTheme.sidebarCollapsedWidth
      : DownloaderTheme.sidebarWidth};
  height: 100%;
  padding: 10px;
  gap: 6px;
  background: var(--dl-sidebar);
  color: var(--dl-sidebar-foreground);
  transition: width 180ms ease;
  overflow: hidden;
`;

/** 侧栏头部 */
const BrandRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  height: 48px;
  padding: 0 6px;
  flex-shrink: 0;
  -webkit-app-region: drag;
`;

/** 品牌图标 */
const Logo = styled.img`
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  object-fit: contain;
  pointer-events: none;
`;

/** 品牌文字 */
const BrandText = styled.span<{ $hidden: boolean }>`
  flex: 1;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: ${(props) => (props.$hidden ? 0 : 1)};
  transition: opacity 120ms ease;
`;

/** 折叠按钮 */
const CollapseButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;
  outline: none;
  -webkit-app-region: no-drag;

  &:hover {
    background: var(--dl-sidebar-accent);
    color: var(--dl-foreground);
  }

  & > svg {
    width: 16px;
    height: 16px;
  }
`;

/** 导航列表 */
const NavList = styled.nav`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-height: 0;
  overflow: hidden;
`;

/** 导航按钮 */
const NavButton = styled.button<{ $active: boolean; $collapsed: boolean }>`
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 42px;
  padding: 0 12px;
  border: none;
  border-radius: 6px;
  background: ${(props) =>
    props.$active
      ? 'color-mix(in srgb, var(--dl-accent-strong) 18%, transparent)'
      : 'transparent'};
  color: ${(props) =>
    props.$active ? 'var(--dl-accent-strong)' : 'var(--dl-sidebar-foreground)'};
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  cursor: pointer;
  outline: none;
  justify-content: ${(props) => (props.$collapsed ? 'center' : 'flex-start')};

  &:hover {
    background: var(--dl-sidebar-accent);
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }

  & > svg {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
  }
`;

/** 导航文字 */
const NavLabel = styled.span<{ $hidden: boolean }>`
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: ${(props) => (props.$hidden ? 0 : 1)};
`;

/** 未读角标 */
const UnreadBadge = styled.span`
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  min-width: 18px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--dl-accent-strong);
  color: var(--dl-accent-contrast);
  font-size: ${DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1;
`;

/** 折叠态未读圆点 */
const UnreadDot = styled.span`
  position: absolute;
  top: 6px;
  right: 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dl-destructive);
`;

/** 侧栏底部 */
const Footer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
  padding-top: 6px;
  border-top: 1px solid var(--dl-border);
`;

/** 窗口控制行 */
const WindowControls = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  padding: 4px 0;
`;

/** 窗口控制按钮 */
const WindowButton = styled.button<{ $danger?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;
  outline: none;

  &:hover {
    background: ${(props) =>
      props.$danger ? 'var(--dl-destructive)' : 'var(--dl-sidebar-accent)'};
    color: ${(props) => (props.$danger ? '#ffffff' : 'var(--dl-foreground)')};
  }

  & > svg {
    width: 12px;
    height: 12px;
  }
`;

/** 侧栏属性 */
interface SidebarProps {
  /** 窗口动作 */
  app: string;
  /** 窗口尺寸模式 */
  size: string;
}

/**
 * 下载中心侧栏
 * @param props 侧栏属性
 * @returns 侧栏元素
 */
export const Sidebar: React.FC<SidebarProps> = ({ app, size }: SidebarProps) => {
  const {
    navKey,
    navigate,
    collapsed,
    toggleCollapsed,
    wnapp,
    openAddTask,
  } = useDownloadCenterNav();
  const dispatch = useDispatch();
  const { toolDrag, toolClick } = useWindowDrag({
    containerId: `${wnapp.icon}App`,
    windowApp: wnapp,
  })[1];
  const [notificationsResult, refetchNotifications] = useQueryNotifications({
    limit: 1,
  });
  const [preferencesResult] = useLoadPreferences();
  const unread = notificationsResult.data?.unread ?? 0;
  const badgeStyle = String(
    preferencesResult.data?.user?.['notification-badge-style'] ?? 'count',
  );

  // 保存刷新函数引用
  const refetchRef = useRef(refetchNotifications);
  refetchRef.current = refetchNotifications;

  // 订阅通知变更以刷新未读角标
  useEffect(() => {
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.Aria2MonitorEvent,
      (...args: unknown[]) => {
        const payload = args[0] as { type?: string } | undefined;
        if (
          payload?.type === 'notification-added' ||
          payload?.type === 'notifications-changed'
        ) {
          void refetchRef.current();
        }
      },
    );
    return () => {
      unsubscribe?.();
    };
  }, []);

  // 点击导航
  const handleNavigate = useCallback(
    (key: DownloadCenterNavKey) => {
      navigate(key);
    },
    [navigate],
  );

  // 窗口控制
  const handleWindowAction = useCallback(
    (payload: 'mnmz' | 'mxmz' | 'close') => {
      dispatch({ type: app, payload });
    },
    [app, dispatch],
  );

  // 新增任务
  const handleAddTask = useCallback(() => {
    openAddTask();
  }, [openAddTask]);

  return (
    <Root
      $collapsed={collapsed}
      onClick={toolClick}
      data-op="0"
    >
      <BrandRow
        onMouseDown={size !== 'full' ? toolDrag : undefined}
      >
        <Logo src="img/icon/downloadFlat.png" alt={t("Download Center")} />
        <BrandText $hidden={collapsed}>{t("Download Center")}</BrandText>
        <CollapseButton
          type="button"
          aria-label={collapsed ? t("Expand sidebar") : t("Collapse sidebar")}
          onClick={(event) => {
            event.stopPropagation();
            toggleCollapsed();
          }}
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </CollapseButton>
      </BrandRow>

      <NavList>
        <NavButton
          type="button"
          $active={false}
          $collapsed={collapsed}
          onClick={handleAddTask}
        >
          <Download />
          <NavLabel $hidden={collapsed}>{t("New task")}</NavLabel>
        </NavButton>
        {NAV_ITEMS.map((item) =>
          collapsed ? (
            <DownloaderTooltip key={item.key} title={item.label} placement="right">
              <NavButton
                type="button"
                $active={navKey === item.key}
                $collapsed
                aria-label={item.label}
                onClick={() => handleNavigate(item.key)}
              >
                {item.icon}
              </NavButton>
            </DownloaderTooltip>
          ) : (
            <NavButton
              key={item.key}
              type="button"
              $active={navKey === item.key}
              $collapsed={false}
              onClick={() => handleNavigate(item.key)}
            >
              {item.icon}
              <NavLabel $hidden={false}>{item.label}</NavLabel>
            </NavButton>
          ),
        )}
      </NavList>

      <Footer>
        <NavButton
          type="button"
          $active={navKey === 'notifications'}
          $collapsed={collapsed}
          onClick={() => handleNavigate('notifications')}
        >
          <Bell />
          <NavLabel $hidden={collapsed}>{t("Notifications")}</NavLabel>
          {unread > 0 &&
          badgeStyle !== 'hidden' &&
          (collapsed || badgeStyle === 'dot') ? (
            <UnreadDot />
          ) : null}
          {unread > 0 && !collapsed && badgeStyle === 'count' ? (
            <UnreadBadge>{unread > 99 ? '99+' : unread}</UnreadBadge>
          ) : null}
        </NavButton>
        <WindowControls>
          <WindowButton
            type="button"
            aria-label={t("Minimize")}
            onClick={() => handleWindowAction('mnmz')}
          >
            <Minus />
          </WindowButton>
          <WindowButton
            type="button"
            aria-label={size === 'full' ? t("Restore") : t("Maximize")}
            onClick={() => handleWindowAction('mxmz')}
          >
            <Square />
          </WindowButton>
          <WindowButton
            type="button"
            aria-label={t("Close")}
            $danger
            onClick={() => handleWindowAction('close')}
          >
            <X />
          </WindowButton>
        </WindowControls>
      </Footer>
    </Root>
  );
};
