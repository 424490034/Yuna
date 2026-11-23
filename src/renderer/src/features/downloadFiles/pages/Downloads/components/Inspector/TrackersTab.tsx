import { t } from '../../../../i18n';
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
    healthMap,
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
          <span>{t("Private torrent: keep only the torrent's own trackers and do not merge global trackers.")}</span>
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
            {t("Retry")}
          </DownloaderButton>
        </Alert>
      ) : null}

      <SummaryBar>
        <SummaryText>
          {t("Total")} {rows.length} {t("trackers · active")}{' '}
          {plan?.effective.length ?? 0}
          {hasChanges ? (
            <>
              {' · '}
              <DriftText>{plan?.driftCount ?? 0} {t("items to sync")}</DriftText>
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
              {t("Edit trackers")}
            </DownloaderButton>
            <DownloaderButton
              size="xs"
              variant={hasChanges ? 'primary' : 'outline'}
              disabled={!plan || loadingPlan || Boolean(syncDisabledReason)}
              title={syncDisabledReason}
              onClick={() => setPreviewOpen(true)}
            >
              <RefreshCw /> {t("Sync global")}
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
              {t("Cancel")}
            </DownloaderButton>
            <DownloaderButton
              size="xs"
              variant="primary"
              loading={busy === 'save'}
              disabled={busy !== null}
              onClick={() => void handleSave()}
            >
              {t("Save")}
            </DownloaderButton>
          </Actions>
        ) : null}
      </SummaryBar>

      {mode === 'edit' ? (
        <>
          <DownloaderTextarea
            rows={8}
            value={draft}
            placeholder={t("One tracker URL per line; leave empty to add no extra trackers")}
            onChange={(event) => setDraft(event.target.value)}
          />
          <EditHint>
            {t("The torrent's own trackers are kept automatically; active tasks pause before saving and resume afterwards.")}
          </EditHint>
        </>
      ) : (
        <TrackerPlanList rows={rows} loading={loadingPlan} />
      )}

      <TrackerPreviewModal
        open={previewOpen}
        plan={plan}
        healthMap={healthMap}
        applying={busy === 'apply'}
        canApply={hasChanges && busy === null}
        onApply={(trackers) => void handleApply(trackers)}
        onClose={() => {
          if (busy === null) {
            setPreviewOpen(false);
          }
        }}
      />
    </>
  );
};
