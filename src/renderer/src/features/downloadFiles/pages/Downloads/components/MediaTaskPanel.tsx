import { t } from '../../../i18n';
import React, { useCallback, useMemo } from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import type { MediaDownloadTask } from '../../../../../apis/aria2/media';
import { formatBytes } from '../utils';
import { MediaTaskEmptyState } from './MediaTaskEmptyState';
import {
  formatMediaDuration,
  MEDIA_STATUS_LABELS,
  mediaStatusTone,
} from './mediaTaskPanelUtils';
import {
  Actions,
  Body,
  ErrorBar,
  ErrorText,
  FileIcon,
  Filename,
  KindBadge,
  Meta,
  OutputPath,
  Panel,
  PanelHeader,
  PanelTitle,
  ProgressFill,
  ProgressPulse,
  ProgressTrack,
  StatusText,
  TaskCount,
  TaskList,
  TaskRow,
  TitleRow,
} from './MediaTaskPanel.styles';

/** 媒体任务面板属性 */
export interface MediaTaskPanelProps {
  /** 任务列表 */
  tasks: MediaDownloadTask[];
  /** 取消中的任务 */
  pendingIds: string[];
  /** 错误信息 */
  error?: string;
  /** 取消任务 */
  onCancel: (id: string) => void;
  /** 暂停任务 */
  onPause?: (id: string) => void;
  /** 恢复任务 */
  onResume?: (id: string) => void;
  /** Retry a failed or cancelled task */
  onRetry?: (id: string) => void;
  /** Whether finished tasks are being cleared */
  clearing?: boolean;
  /** Clear finished tasks */
  onClear?: () => void;
  /** 刷新任务 */
  onRefresh?: () => void;
  /** 打开新建媒体任务入口 */
  onCreateTask?: () => void;
}

/**
 * 媒体下载任务面板
 * 仅在有任务时渲染，展示进度、速度、输出文件与取消操作
 * @param props 面板属性
 * @returns 面板元素
 */
export const MediaTaskPanel: React.FC<MediaTaskPanelProps> = ({
  tasks,
  pendingIds,
  error,
  onCancel,
  onPause,
  onResume,
  onRetry,
  clearing,
  onClear,
  onRefresh,
  onCreateTask,
}: MediaTaskPanelProps) => {
  // 是否全部结束
  const allFinished = useMemo(
    () =>
      tasks.length > 0 &&
      tasks.every(
        (task) =>
          task.status === 'completed' ||
          task.status === 'failed' ||
          task.status === 'cancelled',
      ),
    [tasks],
  );

  // 取消任务
  const handleCancel = useCallback(
    (id: string) => {
      onCancel(id);
    },
    [onCancel],
  );

  if (tasks.length === 0) {
    return onCreateTask ? (
      <MediaTaskEmptyState onCreateTask={onCreateTask} />
    ) : null;
  }

  return (
    <Panel data-testid="media-task-panel">
      <PanelHeader>
        <PanelTitle>
          {t('Media downloads')}
          <TaskCount>{tasks.length}</TaskCount>
        </PanelTitle>
        {onRefresh && !allFinished ? (
          <DownloaderButton size="xs" variant="ghost" onClick={onRefresh}>
            {t('Refresh')}
          </DownloaderButton>
        ) : null}
        {onClear && allFinished ? (
          <DownloaderButton
            size="xs"
            variant="ghost"
            loading={Boolean(clearing)}
            onClick={onClear}
          >
            {t('Clear completed records')}
          </DownloaderButton>
        ) : null}
      </PanelHeader>
      <TaskList>
        {tasks.map((task) => {
          const running =
            task.status === 'queued' ||
            task.status === 'downloading' ||
            task.status === 'paused';
          const pending = pendingIds.includes(task.id);
          return (
            <TaskRow key={task.id}>
              <FileIcon aria-hidden="true" />
              <Body>
                <TitleRow>
                  <Filename title={task.filename}>{task.filename}</Filename>
                  <KindBadge>{task.kind.toUpperCase()}</KindBadge>
                  <StatusText $tone={mediaStatusTone(task.status)}>
                    {t(MEDIA_STATUS_LABELS[task.status])}
                  </StatusText>
                </TitleRow>
                <Meta>
                  {task.downloadedBytes > 0 ? (
                    <span>{formatBytes(task.downloadedBytes)}</span>
                  ) : null}
                  {task.speed ? (
                    <span>
                      {t('Speed')} {task.speed}
                    </span>
                  ) : null}
                  {task.processedMs > 0 ? (
                    <span>{formatMediaDuration(task.processedMs)}</span>
                  ) : null}
                  {task.progressPercent !== null ? (
                    <span>{task.progressPercent}%</span>
                  ) : null}
                  {task.status === 'completed' ? (
                    <OutputPath title={task.outputPath}>
                      {t('Output file')}: {task.filename}
                    </OutputPath>
                  ) : null}
                  {task.error ? (
                    <ErrorText title={task.error}>{task.error}</ErrorText>
                  ) : null}
                </Meta>
              </Body>
              <ProgressTrack aria-hidden="true">
                {task.progressPercent === null ? (
                  running ? <ProgressPulse /> : null
                ) : (
                  <ProgressFill $percent={task.progressPercent} />
                )}
              </ProgressTrack>
              <Actions>
                {task.status === 'downloading' && onPause ? (
                  <DownloaderButton
                    size="xs"
                    variant="outline"
                    loading={pending}
                    onClick={() => onPause(task.id)}
                  >
                    {t('Pause')}
                  </DownloaderButton>
                ) : null}
                {task.status === 'paused' && onResume ? (
                  <DownloaderButton
                    size="xs"
                    variant="outline"
                    loading={pending}
                    onClick={() => onResume(task.id)}
                  >
                    {t('Resume')}
                  </DownloaderButton>
                ) : null}
                {running ? (
                  <DownloaderButton
                    size="xs"
                    variant="outline"
                    loading={pending}
                    onClick={() => handleCancel(task.id)}
                  >
                    {t('Cancel')}
                  </DownloaderButton>
                ) : onRetry &&
                  (task.status === 'failed' || task.status === 'cancelled') ? (
                  <DownloaderButton
                    size="xs"
                    variant="outline"
                    loading={pending}
                    onClick={() => onRetry(task.id)}
                  >
                    {t('Retry')}
                  </DownloaderButton>
                ) : null}
              </Actions>
            </TaskRow>
          );
        })}
      </TaskList>
      {error ? (
        <ErrorBar>
          <ErrorText title={error}>{error}</ErrorText>
        </ErrorBar>
      ) : null}
    </Panel>
  );
};
