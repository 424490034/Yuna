import { t } from '../../../../i18n';
import React, { useMemo } from 'react';
import { Drawer } from 'antd';
import { FolderOpen, Pause, Play, RotateCcw, Trash2 } from 'lucide-react';
import { useWindowWrapperConfigContext } from '../../../../../../providers/windowWrapperConfig';
import { DownloaderButton } from '../../../../components/ui/Button';
import type { DownloadTaskView } from '../../types';
import { formatBytes, getProgress } from '../../utils';
import type { DownloadRowAction } from '../DownloadRow';
import { GroupChildTable } from './GroupChildTable';
import {
  DrawerActions,
  DrawerBody,
  DrawerHeader,
  DrawerSummary,
  DrawerTitle,
} from './styles';

/** 抽屉属性 */
export interface GroupDrawerProps {
  /** 是否打开 */
  open: boolean;
  /** 批次父行 */
  group: DownloadTaskView | null;
  /** 已选子任务 */
  selectedIds: string[];
  /** 焦点子任务 */
  focusedId: string | null;
  /** 处理中的子任务 */
  pendingIds: string[];
  /** 关闭 */
  onClose: () => void;
  /** 子任务选择 */
  onToggleChild: (gid: string) => void;
  /** 子任务点击 */
  onChildClick: (task: DownloadTaskView, event: React.MouseEvent) => void;
  /** 子任务操作 */
  onAction: (action: DownloadRowAction, task: DownloadTaskView) => void;
  /** 父行操作 */
  onGroupAction: (action: DownloadRowAction, group: DownloadTaskView) => void;
}

/**
 * 批次子任务抽屉
 * @param props 抽屉属性
 * @returns 抽屉元素
 */
export const GroupDrawer: React.FC<GroupDrawerProps> = ({
  open,
  group,
  selectedIds,
  focusedId,
  pendingIds,
  onClose,
  onToggleChild,
  onChildClick,
  onAction,
  onGroupAction,
}: GroupDrawerProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const container = containerId
    ? document.getElementById(containerId)
    : null;
  const progress = group ? Math.round(getProgress(group)) : 0;
  const header = useMemo(
    () =>
      group ? (
        <DrawerHeader>
          <DrawerTitle>
            <span>{group.name}</span>
          </DrawerTitle>
          <DrawerSummary>
            <span>{group.statusText}</span>
            <span>
              {formatBytes(group.completedBytes)} / {formatBytes(group.totalBytes)}
            </span>
            <span>{progress}%</span>
          </DrawerSummary>
          <DrawerActions>
            <DownloaderButton
              type="button"
              size="icon-sm"
              variant="outline"
              title={t('Pause batch')}
              aria-label={t('Pause batch')}
              onClick={() => onGroupAction('pause', group)}
            >
              <Pause size={14} />
            </DownloaderButton>
            <DownloaderButton
              type="button"
              size="icon-sm"
              variant="outline"
              title={t('Resume batch')}
              aria-label={t('Resume batch')}
              onClick={() => onGroupAction('resume', group)}
            >
              <Play size={14} />
            </DownloaderButton>
            <DownloaderButton
              type="button"
              size="icon-sm"
              variant="outline"
              title={t('Retry batch')}
              aria-label={t('Retry batch')}
              onClick={() => onGroupAction('retry', group)}
            >
              <RotateCcw size={14} />
            </DownloaderButton>
            <DownloaderButton
              type="button"
              size="icon-sm"
              variant="outline"
              title={t('Open batch folder')}
              aria-label={t('Open batch folder')}
              onClick={() => void onGroupAction('open-folder', group)}
            >
              <FolderOpen size={14} />
            </DownloaderButton>
            <DownloaderButton
              type="button"
              size="icon-sm"
              variant="destructive"
              title={t('Remove batch')}
              aria-label={t('Remove batch')}
              onClick={() => onGroupAction('remove', group)}
            >
              <Trash2 size={14} />
            </DownloaderButton>
          </DrawerActions>
        </DrawerHeader>
      ) : null,
    [group, onGroupAction, progress],
  );

  return (
    <Drawer
      open={open}
      title={header}
      size={720}
      onClose={onClose}
      destroyOnClose
      getContainer={container ?? false}
      styles={{
        body: { display: 'flex', flexDirection: 'column', minHeight: 0 },
      }}
    >
      <DrawerBody>
        {group ? (
          <GroupChildTable
            group={group}
            selectedIds={selectedIds}
            focusedId={focusedId}
            pendingIds={pendingIds}
            onToggleChild={onToggleChild}
            onChildClick={onChildClick}
            onAction={onAction}
          />
        ) : null}
      </DrawerBody>
    </Drawer>
  );
};
