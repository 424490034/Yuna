import { t } from '../../../../i18n';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import {
  ChevronDown,
  CircleStop,
  Copy,
  Download,
  FolderOpen,
  Grid3x3,
  Info,
  Pause,
  Play,
  RadioTower,
  RefreshCw,
  RotateCw,
  SquareActivity,
  Trash2,
  Users,
  Files,
  Target,
} from 'lucide-react';
import { useQueryActivity } from '../../../../../../apis/aria2/downloader';
import { DownloaderTabs } from '../../../../components/ui/Tabs';
import { DownloaderButton } from '../../../../components/ui/Button';
import {
  Alert,
  Spinner,
  StatusPill,
} from '../../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../../styles/tokens';
import { useWindowWrapperConfigContext } from '../../../../../../providers/windowWrapperConfig';
import type { DownloadTaskView } from '../../types';
import type { DownloadRowAction } from '../DownloadRow';
import { useTaskDetail } from '../../hooks/useTaskDetail';
import { formatBytes, getProgress } from '../../utils';
import { OverviewTab } from './OverviewTab';
import { FilesTab } from './FilesTab';
import { PiecesTab } from './PiecesTab';
import { PeersTab } from './PeersTab';
import { TrackersTab } from './TrackersTab';
import { ActivityTab } from './ActivityTab';
import { MultiSelectionSummary } from './MultiSelectionSummary';
import { MultiSelectionActions } from './MultiSelectionActions';
import { buildSeedingMetrics } from './utils/seeding';
import { SeedTargetDialog } from './components/SeedTargetDialog';

/** 抽屉根元素 */
const Root = styled.section<{ $height: number }>`
  position: relative;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  width: 100%;
  height: ${(props) => `${props.$height}px`};
  border-top: 1px solid var(--dl-border);
  background: var(--dl-background);
  box-shadow: 0 -4px 16px rgb(15 23 42 / 10%);
`;

/** 拖拽手柄 */
const ResizeHandle = styled.div`
  height: 6px;
  flex-shrink: 0;
  cursor: ns-resize;
  background: transparent;

  &:hover {
    background: color-mix(in srgb, var(--dl-focus-ring) 25%, transparent);
  }
`;

/** 头部 */
const Head = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 20px 12px;
`;

/** 标题区 */
const TitleBlock = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 4px;
`;

/** 名称 */
const Name = styled.div`
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 路径 */
const PathText = styled.div`
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 头部右侧 */
const HeadRight = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
`;

/** 主体 */
const Body = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 16px;
  padding: 0 20px 20px;
  overflow: auto;
`;

/** 详情状态提示 */
const DetailNotice = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 操作栏 */
const ActionBar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  padding: 12px 20px;
  border-top: 1px solid var(--dl-border);
`;

/** 检查器属性 */
export interface InspectorProps {
  /** 当前任务 */
  task: DownloadTaskView | null;
  /** 已选任务 */
  selectedTasks?: DownloadTaskView[];
  /** 是否可见 */
  visible: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 行操作 */
  onAction: (
    action: DownloadRowAction,
    task: DownloadTaskView,
  ) => void | Promise<void>;
}

/**
 * 任务检查器
 * @param props 检查器属性
 * @returns 检查器元素
 */
export const Inspector: React.FC<InspectorProps> = ({
  task,
  selectedTasks = [],
  visible,
  onClose,
  onAction,
}: InspectorProps) => {
  const { contentHeight } = useWindowWrapperConfigContext();
  const [height, setHeight] = useState<number | null>(null);
  const [tab, setTab] = useState('overview');
  const [pendingAction, setPendingAction] =
    useState<DownloadRowAction | null>(null);
  const [seedTargetOpen, setSeedTargetOpen] = useState(false);
  const [activityResult] = useQueryActivity({ sampleLimit: 1 });
  const {
    status,
    files,
    peers,
    options,
    loading: detailLoading,
    error: detailError,
    empty: detailEmpty,
    refresh,
  } = useTaskDetail(task?.id ?? '', visible && Boolean(task));

  // 做种指标
  const seeding = useMemo(
    () => (task ? buildSeedingMetrics(task, status, options) : null),
    [options, status, task],
  );

  // 切换任务时回到概览
  useEffect(() => {
    setTab('overview');
    setSeedTargetOpen(false);
  }, [task?.id]);

  // 默认高度
  const resolvedHeight = useMemo(() => {
    if (height) {
      return height;
    }
    const base = contentHeight && contentHeight > 0 ? contentHeight : 600;
    return Math.max(260, Math.round(base * 0.55));
  }, [contentHeight, height]);

  // 拖拽调整高度
  const handleResizeStart = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      const startY = event.clientY;
      const startHeight = resolvedHeight;
      const containerHeight = contentHeight ?? 600;

      const handleMove = (moveEvent: MouseEvent) => {
        const next = startHeight - (moveEvent.clientY - startY);
        setHeight(
          Math.min(
            Math.max(180, containerHeight - 120),
            Math.max(180, next),
          ),
        );
      };
      const handleUp = () => {
        document.removeEventListener('mousemove', handleMove);
        document.removeEventListener('mouseup', handleUp);
      };

      document.addEventListener('mousemove', handleMove);
      document.addEventListener('mouseup', handleUp);
    },
    [contentHeight, resolvedHeight],
  );

  // 复制链接
  const handleCopyLink = useCallback(() => {
    if (!task) {
      return;
    }
    void onAction('copy-link', task);
  }, [onAction, task]);

  // 执行任务动作并防止重复提交
  const runAction = useCallback(
    async (action: DownloadRowAction) => {
      if (!task || pendingAction) {
        return;
      }
      setPendingAction(action);
      try {
        await onAction(action, task);
      } finally {
        setPendingAction(null);
      }
    },
    [onAction, pendingAction, task],
  );

  if (!visible) {
    return null;
  }

  // 多选任务汇总
  if (selectedTasks.length > 1) {
    return (
      <Root $height={resolvedHeight}>
        <ResizeHandle
          role="separator"
          aria-label={t("Resize details panel")}
          onMouseDown={handleResizeStart}
        />
        <Head>
          <TitleBlock>
            <Name>{t("Selected")} {selectedTasks.length} {t("tasks")}</Name>
            <PathText>{t("Selection summary")}</PathText>
          </TitleBlock>
          <HeadRight>
            <DownloaderButton
              size="icon-sm"
              variant="ghost"
              aria-label={t("Close details")}
              onClick={onClose}
            >
              <ChevronDown />
            </DownloaderButton>
          </HeadRight>
        </Head>
        <Body>
          <MultiSelectionSummary tasks={selectedTasks} />
        </Body>
        <ActionBar>
          <MultiSelectionActions tasks={selectedTasks} />
        </ActionBar>
      </Root>
    );
  }

  if (!task) {
    return null;
  }

  const isBt = Boolean(status?.bittorrent) || task.isBitTorrent;
  const canEditSeedTarget =
    isBt &&
    (task.status === 'active' ||
      task.status === 'paused' ||
      task.status === 'waiting');
  const isMetalink = task.type === 'metalink';
  const canSelectFiles = isBt || isMetalink;
  const canVerify = isBt && (task.status === 'complete' || task.status === 'error');
  // 文件选择只读原因
  const fileReadOnlyReason = !canSelectFiles
    ? t("File selection is only available for BT / Metalink tasks")
    : task.status === 'complete'
      ? t("The task has completed; file selection is read-only")
      : task.status === 'removed'
        ? t("The task was removed; file selection is read-only")
        : task.status === 'error'
          ? t("The task failed; file selection is read-only")
          : files.length <= 1
            ? t("The file list is not ready or contains only one file")
            : '';
  const filesReadOnly = Boolean(fileReadOnlyReason);

  const tabs = [
    { key: 'overview', label: t("Overview"), icon: <Info /> },
    { key: 'files', label: t("Files"), icon: <Files /> },
    { key: 'pieces', label: t("Pieces"), icon: <Grid3x3 /> },
    ...(isBt
      ? [
          { key: 'peers', label: t("Peers"), icon: <Users /> },
          { key: 'trackers', label: 'Trackers', icon: <RadioTower /> },
        ]
      : []),
    { key: 'activity', label: t("Activity"), icon: <SquareActivity /> },
  ];

  // 当前 tab 不可用时回退概览
  const activeTab = tabs.some((item) => item.key === tab) ? tab : 'overview';

  return (
    <Root $height={resolvedHeight}>
      <ResizeHandle
        role="separator"
        aria-label={t("Resize details panel")}
        onMouseDown={handleResizeStart}
      />
      <Head data-testid="inspector-head">
        <TitleBlock>
          <Name title={task.name}>{task.name}</Name>
          <PathText title={task.dir}>{task.dir || '—'}</PathText>
        </TitleBlock>
        <HeadRight>
          <StatusPill $tone={task.tone}>{task.statusText}</StatusPill>
          <span>{getProgress(task).toFixed(1)}%</span>
          <span>{formatBytes(task.totalBytes)}</span>
          <DownloaderButton
            size="icon-sm"
            variant="ghost"
            aria-label={t("Close details")}
            onClick={onClose}
          >
            <ChevronDown />
          </DownloaderButton>
        </HeadRight>
      </Head>
      <Body data-testid="inspector-body">
        {detailLoading ? (
          <DetailNotice>
            <Spinner $size={12} />
            <span>{t("Loading task details...")}</span>
          </DetailNotice>
        ) : null}
        {detailError ? (
          <Alert $tone="error" role="alert">
            {t("Failed to load task")}: {detailError}
          </Alert>
        ) : null}
        {!detailLoading && !detailError && detailEmpty ? (
          <DetailNotice>{t("Task details unavailable")}</DetailNotice>
        ) : null}
        <DownloaderTabs items={tabs} value={activeTab} onChange={setTab} />
        {activeTab === 'overview' ? (
          <OverviewTab
            task={task}
            status={status}
            options={options}
            events={activityResult.data?.events ?? []}
          />
        ) : null}
        {activeTab === 'files' ? (
          <FilesTab
            gid={task.id}
            files={files}
            readOnly={filesReadOnly}
            readOnlyReason={fileReadOnlyReason}
            {...(canVerify
              ? {
                  onVerify: () => {
                    void runAction('bt-recheck');
                  },
                  verifying: pendingAction === 'bt-recheck',
                  verifyDisabled: pendingAction !== null,
                }
              : {})}
          />
        ) : null}
        {activeTab === 'pieces' ? <PiecesTab status={status} /> : null}
        {activeTab === 'peers' ? <PeersTab peers={peers} /> : null}
        {activeTab === 'trackers' ? (
          <TrackersTab task={task} status={status} onRefresh={refresh} />
        ) : null}
        {activeTab === 'activity' ? (
          <ActivityTab
            gid={task.id}
            events={activityResult.data?.events ?? []}
          />
        ) : null}
      </Body>
      <ActionBar data-testid="inspector-action-bar">
        {task.status === 'active' ? (
          <DownloaderButton
            size="xs"
            variant="outline"
            loading={pendingAction === 'pause'}
            disabled={pendingAction !== null}
            onClick={() => void runAction('pause')}
          >
            <Pause /> {t("Pause")}
          </DownloaderButton>
        ) : null}
        {task.status === 'paused' || task.status === 'waiting' ? (
          <DownloaderButton
            size="xs"
            variant="outline"
            loading={pendingAction === 'resume'}
            disabled={pendingAction !== null}
            onClick={() => void runAction('resume')}
          >
            <Play /> {t("Resume")}
          </DownloaderButton>
        ) : null}
        {task.status === 'error' ? (
          <DownloaderButton
            size="xs"
            variant="outline"
            loading={pendingAction === 'retry'}
            disabled={pendingAction !== null}
            onClick={() => void runAction('retry')}
          >
            <RotateCw /> {t("Retry")}
          </DownloaderButton>
        ) : null}
        {task.status === 'complete' && isBt ? (
          <DownloaderButton
            size="xs"
            variant="outline"
            loading={pendingAction === 'reseed'}
            disabled={pendingAction !== null}
            onClick={() => void runAction('reseed')}
          >
            <RefreshCw /> {t("Seed again")}
          </DownloaderButton>
        ) : null}
        {task.status === 'complete' ? (
          <DownloaderButton
            size="xs"
            variant="outline"
            loading={pendingAction === 'redownload'}
            disabled={pendingAction !== null}
            onClick={() => void runAction('redownload')}
          >
            <Download /> {t("Re-download")}
          </DownloaderButton>
        ) : null}
        {canEditSeedTarget ? (
          <DownloaderButton
            size="xs"
            variant="outline"
            disabled={pendingAction !== null}
            onClick={() => setSeedTargetOpen(true)}
          >
            <Target /> {t("Seed target")}
          </DownloaderButton>
        ) : null}
        {task.isSeeding ? (
          <DownloaderButton
            size="xs"
            variant="outline"
            loading={pendingAction === 'stop-seeding'}
            disabled={pendingAction !== null}
            onClick={() => void runAction('stop-seeding')}
          >
            <CircleStop /> {t("Stop seeding")}
          </DownloaderButton>
        ) : null}
        <DownloaderButton
          size="xs"
          variant="outline"
          loading={pendingAction === 'open-folder'}
          disabled={pendingAction !== null}
          onClick={() => void runAction('open-folder')}
        >
          <FolderOpen /> {t("Open folder")}
        </DownloaderButton>
        <DownloaderButton size="xs" variant="outline" onClick={handleCopyLink}>
          <Copy /> {t("Copy link")}
        </DownloaderButton>
        <DownloaderButton
          size="xs"
          variant="outline"
          loading={pendingAction === 'remove'}
          disabled={pendingAction !== null}
          onClick={() => void runAction('remove')}
        >
          <Trash2 /> {t("Remove")}
        </DownloaderButton>
        {isBt && seeding ? (
          <>
            <span>{t("Share ratio")} {seeding.ratioText}</span>
            <span>
              {t("Seeding")} {seeding.durationText} / {seeding.limitText}
            </span>
          </>
        ) : null}
        <span>
          {options?.split ? t("Connections {0}", { "0": options.split }) : ''}
        </span>
      </ActionBar>
      {canEditSeedTarget ? (
        <SeedTargetDialog
          open={seedTargetOpen}
          task={task}
          options={options}
          onClose={() => setSeedTargetOpen(false)}
          onSaved={() => void refresh()}
        />
      ) : null}
    </Root>
  );
};
