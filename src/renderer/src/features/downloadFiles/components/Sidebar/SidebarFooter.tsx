import React, { useEffect, useRef } from 'react';
import { Bell, Minus, Square, X } from 'lucide-react';
import { t } from '../../i18n';
import { useQueryNotifications } from '../../../../apis/aria2/downloader';
import { useLoadPreferences } from '../../../../apis/aria2/app';
import { IpcMainKey } from '../../../../consts/ipcRenderer';
import { DownloaderTooltip } from '../ui/Menu';
import type { DownloadCenterNavKey } from '../../providers/useDownloadCenterNav';
import {
  Footer,
  FooterActions,
  UnreadCount,
  UnreadDot,
  WindowButton,
  WindowControls,
} from './styles';

/** 窗口动作 */
export type WindowAction = 'mnmz' | 'mxmz' | 'close';

/** 侧栏底部属性 */
interface SidebarFooterProps {
  /** 是否折叠 */
  collapsed: boolean;
  /** 窗口尺寸模式 */
  size: string;
  /** 当前页面 */
  navKey: DownloadCenterNavKey;
  /** 导航回调 */
  onNavigate: (key: DownloadCenterNavKey) => void;
  /** 窗口动作回调 */
  onWindowAction: (action: WindowAction) => void;
}

/**
 * 侧栏底部：通知与窗口控制同排，折叠时竖向居中排列
 * @param props 底部属性
 * @returns 底部元素
 */
export const SidebarFooter: React.FC<SidebarFooterProps> = ({
  collapsed,
  size,
  navKey,
  onNavigate,
  onWindowAction,
}: SidebarFooterProps) => {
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

  // 未读展示：折叠用圆点，展开按偏好显示数字或圆点
  const showDot = unread > 0 && badgeStyle !== 'hidden' && (collapsed || badgeStyle === 'dot');
  const showCount = unread > 0 && !collapsed && badgeStyle === 'count';

  return (
    <Footer>
      <FooterActions $collapsed={collapsed}>
        <DownloaderTooltip title={t('Notifications')} placement={collapsed ? 'right' : 'top'}>
          <WindowButton
            type="button"
            aria-label={t('Notifications')}
            aria-current={navKey === 'notifications' ? 'page' : undefined}
            $active={navKey === 'notifications'}
            onClick={(event) => {
              event.stopPropagation();
              onNavigate('notifications');
            }}
          >
            <Bell />
            {showDot ? <UnreadDot /> : null}
            {showCount ? (
              <UnreadCount>{unread > 99 ? '99+' : unread}</UnreadCount>
            ) : null}
          </WindowButton>
        </DownloaderTooltip>
        <WindowControls $collapsed={collapsed}>
          <DownloaderTooltip title={t('Minimize')} placement="top">
            <WindowButton
              type="button"
              aria-label={t('Minimize')}
              onClick={(event) => {
                event.stopPropagation();
                onWindowAction('mnmz');
              }}
            >
              <Minus />
            </WindowButton>
          </DownloaderTooltip>
          <DownloaderTooltip
            title={size === 'full' ? t('Restore') : t('Maximize')}
            placement="top"
          >
            <WindowButton
              type="button"
              aria-label={size === 'full' ? t('Restore') : t('Maximize')}
              onClick={(event) => {
                event.stopPropagation();
                onWindowAction('mxmz');
              }}
            >
              <Square />
            </WindowButton>
          </DownloaderTooltip>
          <DownloaderTooltip title={t('Close')} placement="top">
            <WindowButton
              type="button"
              aria-label={t('Close')}
              $danger
              onClick={(event) => {
                event.stopPropagation();
                onWindowAction('close');
              }}
            >
              <X />
            </WindowButton>
          </DownloaderTooltip>
        </WindowControls>
      </FooterActions>
    </Footer>
  );
};
