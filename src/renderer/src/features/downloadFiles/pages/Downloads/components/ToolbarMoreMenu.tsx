import { t } from '../../../i18n';
import React, { useCallback, useMemo } from 'react';
import type { MenuProps } from 'antd';
import { MoreHorizontal } from 'lucide-react';
import { DownloaderDropdown } from '../../../components/ui/Menu';
import { useMessage } from '../../../../../hooks/useMessage';
import { ToolbarButton } from '../../../components/Shell/Toolbar';
import { useCompletionShutdown } from './StatusBar/useCompletionShutdown';

/** 更多菜单属性 */
export interface ToolbarMoreMenuProps {
  /** 全部暂停 */
  onPauseAll: () => void;
  /** 全部恢复 */
  onResumeAll: () => void;
  /** 清理已完成 */
  onPurge: () => void;
  /** 批量操作是否进行中 */
  busy: boolean;
}

/**
 * 下载页更多菜单
 * @param props 菜单属性
 * @returns 菜单元素
 */
export const ToolbarMoreMenu: React.FC<ToolbarMoreMenuProps> = ({
  onPauseAll,
  onResumeAll,
  onPurge,
  busy,
}: ToolbarMoreMenuProps) => {
  const message = useMessage();
  const {
    active: shutdownActive,
    available: shutdownAvailable,
    description: shutdownDescription,
    pending: shutdownPending,
    state: shutdownState,
    toggle: toggleShutdown,
  } = useCompletionShutdown();

  // 完成后关机菜单文案
  const shutdownLabel = useMemo(() => {
    if (shutdownPending) {
      return t("Shutdown after completion: processing...");
    }
    return shutdownActive
      ? t("Cancel shutdown after completion")
      : t("Shut down after completion");
  }, [shutdownActive, shutdownPending]);

  // 更多菜单
  const moreItems: MenuProps['items'] = useMemo(
    () => [
      { key: 'pause-all', label: t("Pause all") },
      { key: 'resume-all', label: t("Resume all") },
      { type: 'divider' },
      { key: 'purge', label: t("Clear completed records") },
      { type: 'divider' },
      {
        key: 'completion-shutdown',
        label: shutdownLabel,
        disabled:
          !shutdownAvailable ||
          shutdownPending ||
          shutdownState?.phase === 'requested',
      },
      {
        key: 'completion-shutdown-status',
        label: shutdownDescription,
        disabled: true,
      },
    ],
    [
      shutdownAvailable,
      shutdownDescription,
      shutdownPending,
      shutdownState?.phase,
      shutdownLabel,
    ],
  );

  // 更多菜单点击
  const handleMoreSelect = useCallback(
    (key: string) => {
      if (key === 'pause-all') {
        onPauseAll();
      } else if (key === 'resume-all') {
        onResumeAll();
      } else if (key === 'purge') {
        onPurge();
      } else if (key === 'completion-shutdown') {
        void (async () => {
          const wasActive = shutdownActive;
          const error = await toggleShutdown();
          if (error) {
            message.error(error);
            return;
          }
          message.success(
            wasActive
              ? t("Cancelled shutdown after completion")
              : t("Enabled shutdown after completion"),
          );
        })();
      }
    },
    [message, onPauseAll, onPurge, onResumeAll, shutdownActive, toggleShutdown],
  );

  return (
    <DownloaderDropdown
      trigger={
        <ToolbarButton
          label={t("More")}
          icon={<MoreHorizontal />}
          disabled={busy || shutdownPending}
        />
      }
      items={moreItems}
      onSelect={handleMoreSelect}
    />
  );
};
