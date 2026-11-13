import React from 'react';
import styled from 'styled-components';
import { Lock, RefreshCw } from 'lucide-react';
import type { TaskStatus } from '../../../../../../apis/aria2/query';
import { DownloaderButton } from '../../../../components/ui/Button';
import { DownloaderTextarea } from '../../../../components/ui/Form';
import { Alert } from '../../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../../styles/tokens';
import type { DownloadTaskView } from '../../types';
import { useTaskTrackerPlan } from './hooks/useTaskTrackerPlan';
import { TrackerPlanList } from './components/TrackerPlanList';
import { TrackerPreviewModal } from './components/TrackerPreviewModal';

/** 摘要栏 */
const SummaryBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 摘要文本 */
const SummaryText = styled.span`
  min-width: 0;
`;

/** 漂移高亮 */
const DriftText = styled.span`
  color: var(--dl-foreground);
`;

/** 操作组 */
const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/** 编辑提示 */
const EditHint = styled.div`
  margin-top: 6px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** Tracker 页属性 */
export interface TrackersTabProps {
  /** 任务视图 */
  task: DownloadTaskView;
  /** 任务状态 */
  status?: TaskStatus;
  /** 刷新任务详情 */
  onRefresh: () => Promise<void>;
}

/**
 * 任务 Tracker 页
 * 合并展示原始、全局与黑名单 Tracker，支持预览同步与编辑
 * @param props Tracker 页属性
 * @returns Tracker 页元素
 */
export const TrackersTab: React.FC<TrackersTabProps> = ({
  task,
  status,
  onRefresh,
}: TrackersTabProps) => {
  const {
    plan,
    planError,
    loadingPlan,
    rows,
    editable,
    readOnlyReason,
    hasChanges,
    isPrivate,
    mode,
    draft,
    setDraft,
    previewOpen,
    setPreviewOpen,
    busy,
    syncDisabledReason,
    startEdit,
    cancelEdit,
    handleSave,
    handleApply,
    refreshPlan,
  } = useTaskTrackerPlan({ task, status, onRefresh });

  return (
    <>
      {isPrivate ? (
        <Alert $tone="warning">
          <Lock size={14} />
          <span>私有种子：仅保留种子自带 Tracker，不合并全局 Tracker。</span>
        </Alert>
      ) : null}
      {readOnlyReason ? (
        <Alert $tone="info">
          <span>{readOnlyReason}</span>
        </Alert>
      ) : null}
      {planError ? (
        <Alert $tone="error">
          <span>{planError}</span>
          <DownloaderButton size="xs" variant="outline" onClick={refreshPlan}>
            重试
          </DownloaderButton>
        </Alert>
      ) : null}

      <SummaryBar>
        <SummaryText>
          共 {rows.length} 个 Tracker · 当前生效{' '}
          {plan?.effective.length ?? 0}
          {hasChanges ? (
            <>
              {' · '}
              <DriftText>{plan?.driftCount ?? 0} 项待同步</DriftText>
            </>
          ) : null}
        </SummaryText>
        {editable && mode === 'read' ? (
          <Actions>
            <DownloaderButton
              size="xs"
              variant="outline"
              disabled={!plan || loadingPlan}
              onClick={startEdit}
            >
              编辑 Tracker
            </DownloaderButton>
            <DownloaderButton
              size="xs"
              variant={hasChanges ? 'primary' : 'outline'}
              disabled={!plan || loadingPlan || Boolean(syncDisabledReason)}
              title={syncDisabledReason}
              onClick={() => setPreviewOpen(true)}
            >
              <RefreshCw /> 同步全局
            </DownloaderButton>
          </Actions>
        ) : null}
        {editable && mode === 'edit' ? (
          <Actions>
            <DownloaderButton
              size="xs"
              variant="outline"
              disabled={busy !== null}
              onClick={cancelEdit}
            >
              取消
            </DownloaderButton>
            <DownloaderButton
              size="xs"
              variant="primary"
              loading={busy === 'save'}
              disabled={busy !== null}
              onClick={() => void handleSave()}
            >
              保存
            </DownloaderButton>
          </Actions>
        ) : null}
      </SummaryBar>

      {mode === 'edit' ? (
        <>
          <DownloaderTextarea
            rows={8}
            value={draft}
            placeholder="每行一个 Tracker URL，留空表示不添加额外 Tracker"
            onChange={(event) => setDraft(event.target.value)}
          />
          <EditHint>
            种子自带 Tracker 会自动保留；活动任务保存前会暂停，完成后恢复。
          </EditHint>
        </>
      ) : (
        <TrackerPlanList rows={rows} loading={loadingPlan} />
      )}

      <TrackerPreviewModal
        open={previewOpen}
        plan={plan}
        applying={busy === 'apply'}
        canApply={hasChanges && busy === null}
        onApply={() => void handleApply()}
        onClose={() => {
          if (busy === null) {
            setPreviewOpen(false);
          }
        }}
      />
    </>
  );
};
