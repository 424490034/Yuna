import React, { useCallback } from 'react';
import { useDispatch } from 'react-redux';
import { PanelLeftClose } from 'lucide-react';
import { t } from '../../i18n';
import { useWindowDrag } from '../../../../hooks/useWindowDrag';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import type { DownloadCenterNavKey } from '../../providers/useDownloadCenterNav';
import { DownloaderTooltip } from '../ui/Menu';
import { SidebarNav } from './SidebarNav';
import { SidebarFooter, type WindowAction } from './SidebarFooter';
import {
  BrandRow,
  BrandText,
  CollapseButton,
  Logo,
  LogoButton,
  Root,
} from './styles';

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
  const { navKey, navigate, collapsed, toggleCollapsed, wnapp, openAddTask } =
    useDownloadCenterNav();
  const dispatch = useDispatch();
  const { toolDrag, toolClick } = useWindowDrag({
    containerId: `${wnapp.icon}App`,
    windowApp: wnapp,
  })[1];

  // 点击导航
  const handleNavigate = useCallback(
    (key: DownloadCenterNavKey) => {
      navigate(key);
    },
    [navigate],
  );

  // 窗口控制（阻止冒泡，避免侧栏 front 覆盖关闭/最小化状态）
  const handleWindowAction = useCallback(
    (payload: WindowAction) => {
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
        $collapsed={collapsed}
        onMouseDown={size !== 'full' ? toolDrag : undefined}
      >
        <DownloaderTooltip
          title={collapsed ? t('Expand sidebar') : t('Collapse sidebar')}
          placement="right"
        >
          <LogoButton
            type="button"
            aria-label={collapsed ? t('Expand sidebar') : t('Collapse sidebar')}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              toggleCollapsed();
            }}
          >
            <Logo src="img/icon/downloadFlat.png" alt={t('Download Center')} />
          </LogoButton>
        </DownloaderTooltip>
        {!collapsed ? (
          <>
            <BrandText>{t('Download Center')}</BrandText>
            <CollapseButton
              type="button"
              aria-label={t('Collapse sidebar')}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                toggleCollapsed();
              }}
            >
              <PanelLeftClose />
            </CollapseButton>
          </>
        ) : null}
      </BrandRow>

      <SidebarNav
        collapsed={collapsed}
        navKey={navKey}
        onNavigate={handleNavigate}
        onAddTask={handleAddTask}
      />

      <SidebarFooter
        collapsed={collapsed}
        size={size}
        navKey={navKey}
        onNavigate={handleNavigate}
        onWindowAction={handleWindowAction}
      />
    </Root>
  );
};
