import { t } from '../../../i18n';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import type { MediaDownloadTask } from '../../../../../apis/aria2/media';
import { formatBytes } from '../utils';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { MediaMergeDialog } from './MediaMergeDialog';
import { MediaTaskEmptyState } from './MediaTaskEmptyState';
import { useMediaMerge } from '../hooks/useMediaMerge';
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

/** 媒体任务确认请求 */
type MediaConfirmRequest =
  | { kind: 'clear' }
  | { kind: 'cancel'; task: MediaDownloadTask };

/**
 * 判断回调返回值是否可等待
 * @param value 回调返回值
 * @returns 是否为 Promise
 */
const isPromiseLike = (value: unknown): value is Promise<unknown> =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { then?: unknown }).then === 'function';

/** 媒体任务面板属性 */
export interface MediaTaskPanelProps {
  /** 任务列表 */
  tasks: MediaDownloadTask[];
  /** 取消中的任务 */
  pendingIds: string[];
  /** 错误信息 */
  error?: string;
  /** 取消任务 */
  onCancel: (id: string) => void | Promise<unknown>;
  /** 暂停任务 */
  onPause?: (id: string) => void;
  /** 恢复任务 */
  onResume?: (id: string) => void;
  /** Retry a failed or cancelled task */
  onRetry?: (id: string) => void;
  /** Whether finished tasks are being cleared */
  clearing?: boolean;
  /** Clear finished tasks */
  onClear?: () => void | Promise<unknown>;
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
  // 待确认的危险操作
  const [confirmRequest, setConfirmRequest] =
    useState<MediaConfirmRequest | null>(null);
  // 确认请求是否进行中
  const [confirming, setConfirming] = useState(false);
  // 确认请求失败信息
  const [confirmError, setConfirmError] = useState('');
  // 确认操作同步锁，防止快速重复提交
  const confirmingRef = useRef(false);
  // 是否等待外部上报的请求状态结束
  const waitingExternalRef = useRef(false);
  // 外部上报的请求状态是否已经开始
  const externalStartedRef = useRef(false);
  // 手动合并交互状态
  const merge = useMediaMerge(onRefresh);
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

  // 请求取消任务
  const handleCancel = useCallback((task: MediaDownloadTask) => {
    confirmingRef.current = false;
    waitingExternalRef.current = false;
    externalStartedRef.current = false;
    setConfirmError('');
    setConfirmRequest({ kind: 'cancel', task });
  }, []);

  // 请求清理已结束记录
  const handleClear = useCallback(() => {
    confirmingRef.current = false;
    waitingExternalRef.current = false;
    externalStartedRef.current = false;
    setConfirmError('');
    setConfirmRequest({ kind: 'clear' });
  }, []);

  // 外部上报的请求进行中状态
  const externalPending = useMemo(() => {
    if (!confirmRequest) {
      return false;
    }
    if (confirmRequest.kind === 'clear') {
      return Boolean(clearing);
    }
    return pendingIds.includes(confirmRequest.task.id);
  }, [clearing, confirmRequest, pendingIds]);

  // 确认框 loading 状态
  const confirmLoading = confirming || externalPending;

  // 观察外部请求状态，结束后关闭确认框
  useEffect(() => {
    if (!confirmRequest || !waitingExternalRef.current) {
      return;
    }
    if (externalPending) {
      externalStartedRef.current = true;
      return;
    }
    if (!externalStartedRef.current) {
      return;
    }
    waitingExternalRef.current = false;
    externalStartedRef.current = false;
    confirmingRef.current = false;
    setConfirming(false);
    setConfirmRequest(null);
  }, [confirmRequest, externalPending]);

  // 确认对话框标题
  const confirmTitle = useMemo(() => {
    if (confirmRequest?.kind === 'cancel') {
      return t('Cancel media download');
    }
    return t('Clear completed records');
  }, [confirmRequest]);

  // 确认对话框说明
  const confirmContent = useMemo(() => {
    const base =
      confirmRequest?.kind === 'cancel'
        ? t('Cancel "{0}" and discard its partial output?', {
            '0': confirmRequest.task.filename,
          })
        : t(
            'Clear all finished media task records? Output files will not be deleted.',
          );
    if (!confirmError) {
      return base;
    }
    return `${base} ${confirmError}${error ? `：${error}` : ''}`;
  }, [confirmError, confirmRequest, error]);

  // 确认操作，请求完成后才关闭确认框
  const handleConfirm = useCallback(() => {
    if (!confirmRequest || confirmLoading || confirmingRef.current) {
      return;
    }
    if (confirmRequest.kind === 'clear' && !onClear) {
      setConfirmRequest(null);
      return;
    }
    confirmingRef.current = true;
    setConfirming(true);
    waitingExternalRef.current = false;
    externalStartedRef.current = false;
    const result =
      confirmRequest.kind === 'cancel'
        ? onCancel(confirmRequest.task.id)
        : onClear?.();
    if (isPromiseLike(result)) {
      void result.then(
        (value) => {
          confirmingRef.current = false;
          setConfirming(false);
          if (value === false) {
            setConfirmError(
              confirmRequest.kind === 'cancel'
                ? t('Failed to cancel media download')
                : t('Failed to clear tasks'),
            );
            return;
          }
          setConfirmRequest(null);
        },
        () => {
          // 失败时保留确认框，便于用户重试或取消
          confirmingRef.current = false;
          setConfirming(false);
          setConfirmError(t('Operation failed'));
        },
      );
      return;
    }
    // 同步回调通过外部 pending 状态判断结束时机
    waitingExternalRef.current = true;
  }, [confirmLoading, confirmRequest, onCancel, onClear]);

  // 关闭确认框，请求进行中不可取消
  const handleDialogCancel = useCallback(() => {
    if (confirmLoading) {
      return;
    }
    confirmingRef.current = false;
    waitingExternalRef.current = false;
    externalStartedRef.current = false;
    setConfirmRequest(null);
  }, [confirmLoading]);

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
            onClick={handleClear}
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
                    onClick={() => handleCancel(task)}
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
                {task.status === 'completed' ||
                task.status === 'failed' ||
                task.status === 'cancelled' ? (
                  <DownloaderButton
                    size="xs"
                    variant="outline"
                    onClick={() => merge.open(task)}
                  >
                    {t('Manual merge')}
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
      <ConfirmDialog
        open={Boolean(confirmRequest)}
        title={confirmTitle}
        content={confirmContent}
        danger
        loading={confirmLoading}
        onConfirm={handleConfirm}
        onCancel={handleDialogCancel}
      />
      <MediaMergeDialog state={merge} />
    </Panel>
  );
};
