import React from 'react';
import { Download } from 'lucide-react';
import { t } from '../../i18n';
import { DownloaderTooltip } from '../ui/Menu';
import type { DownloadCenterNavKey } from '../../providers/useDownloadCenterNav';
import { NAV_ITEMS } from './constants';
import { NavButton, NavLabel, NavList } from './styles';

/** 导航列表属性 */
interface SidebarNavProps {
  /** 是否折叠 */
  collapsed: boolean;
  /** 当前页面 */
  navKey: DownloadCenterNavKey;
  /** 导航回调 */
  onNavigate: (key: DownloadCenterNavKey) => void;
  /** 新建任务 */
  onAddTask: () => void;
}

/**
 * 侧栏导航列表
 * @param props 导航属性
 * @returns 导航列表元素
 */
export const SidebarNav: React.FC<SidebarNavProps> = ({
  collapsed,
  navKey,
  onNavigate,
  onAddTask,
}: SidebarNavProps) => {
  /** 新建任务按钮 */
  const addTaskButton = (
    <NavButton
      type="button"
      $active={false}
      $collapsed={collapsed}
      aria-label={t('New task')}
      title={collapsed ? t('New task') : undefined}
      onClick={onAddTask}
    >
      <Download />
      {!collapsed ? <NavLabel>{t('New task')}</NavLabel> : null}
    </NavButton>
  );

  return (
    <NavList>
      {collapsed ? (
        <DownloaderTooltip title={t('New task')} placement="right">
          {addTaskButton}
        </DownloaderTooltip>
      ) : (
        addTaskButton
      )}
      {NAV_ITEMS.map((item) => {
        const button = (
          <NavButton
            key={item.key}
            type="button"
            $active={navKey === item.key}
            $collapsed={collapsed}
            aria-label={item.label}
            title={collapsed ? item.label : undefined}
            onClick={() => onNavigate(item.key)}
          >
            {item.icon}
            {!collapsed ? <NavLabel>{item.label}</NavLabel> : null}
          </NavButton>
        );
        return collapsed ? (
          <DownloaderTooltip key={item.key} title={item.label} placement="right">
            {button}
          </DownloaderTooltip>
        ) : (
          button
        );
      })}
    </NavList>
  );
};
