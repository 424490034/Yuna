import { t } from '../../../../i18n';
import React, { useMemo } from 'react';
import styled from 'styled-components';
import type {
  TaskOptions,
  TaskStatus,
} from '../../../../../../apis/aria2/query';
import type { DownloadTaskView } from '../../types';
import type { Aria2ActivityEvent } from '../../../../../../../../main/utils/aria2/types/monitor';
import { Alert, StatusPill } from '../../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../../styles/tokens';
import {
  formatBytes,
  formatDuration,
  formatSpeed,
  formatTaskTime,
  getProgress,
} from '../../utils';
import { buildSeedingMetrics, getSeedingAnomalyText } from './utils/seeding';
import { TaskErrorDiagnosis } from './components/TaskErrorDiagnosis';
import { TaskHistory } from './components/TaskHistory';
import { TransferLifecycle } from './components/TransferLifecycle';

/** 卡片网格 */
const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px;
`;

/** 信息卡 */
const InfoCard = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dl-muted) 60%, transparent);
`;

/** 卡片标题 */
const CardTitle = styled.div`
  font-size: ${DownloaderTheme.fontSize.micro};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--dl-muted-foreground);
`;

/** 字段行 */
const Field = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
`;

/** 字段标签 */
const Label = styled.span`
  color: var(--dl-muted-foreground);
`;

/** 字段值 */
const Value = styled.span`
  min-width: 0;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  text-align: right;
`;

/** 概览属性 */
export interface OverviewTabProps {
  /** 任务视图 */
  task: DownloadTaskView;
  /** 任务状态 */
  status?: TaskStatus;
  /** 任务选项 */
  options?: TaskOptions;
  /** 任务事件 */
  events: Aria2ActivityEvent[];
}

/**
 * 检查器概览页
 * @param props 概览属性
 * @returns 概览元素
 */
export const OverviewTab: React.FC<OverviewTabProps> = ({
  task,
  status,
  options,
  events,
}: OverviewTabProps) => {
  const progress = getProgress(task);
  // 错误诊断信息
  const diagnosis = task.errorDiagnosis;
  // 做种指标
  const seeding = useMemo(
    () => buildSeedingMetrics(task, status, options),
    [options, status, task],
  );

  return (
    <>
      {diagnosis ? (
        <TaskErrorDiagnosis diagnosis={diagnosis} />
      ) : task.errorMessage ? (
        <Alert $tone="error">
          <span>{t("Failure reason:")}{' '}{task.errorMessage}</span>
        </Alert>
      ) : null}
      {seeding.anomaly ? (
        <Alert $tone="warning">
          <span>{getSeedingAnomalyText(seeding.anomaly)}</span>
        </Alert>
      ) : null}
      <Grid>
        <TransferLifecycle task={task} status={status} />
        <InfoCard>
          <CardTitle>{t("Transfer")}</CardTitle>
          <Field>
            <Label>{t("Download speed")}</Label>
            <Value>{formatSpeed(task.downloadSpeed)}</Value>
          </Field>
          <Field>
            <Label>{t("Upload speed")}</Label>
            <Value>{formatSpeed(task.uploadSpeed)}</Value>
          </Field>
          <Field>
            <Label>{t("Downloaded")}</Label>
            <Value>{formatBytes(task.completedBytes)}</Value>
          </Field>
          <Field>
            <Label>{t("Total uploaded")}</Label>
            <Value>{formatBytes(Number(status?.uploadLength ?? 0))}</Value>
          </Field>
        </InfoCard>

        <InfoCard>
          <CardTitle>{t("Progress")}</CardTitle>
          <Field>
            <Label>{t("Status")}</Label>
            <Value>
              <StatusPill $tone={task.tone}>{task.statusText}</StatusPill>
            </Value>
          </Field>
          <Field>
            <Label>{t("Download progress")}</Label>
            <Value>{progress.toFixed(1)}%</Value>
          </Field>
          <Field>
            <Label>{t("Size")}</Label>
            <Value>{formatBytes(task.totalBytes)}</Value>
          </Field>
          <Field>
            <Label>{t("Time remaining")}</Label>
            <Value>{formatDuration(task.etaSeconds)}</Value>
          </Field>
        </InfoCard>

        <InfoCard>
          <CardTitle>{t("Network")}</CardTitle>
          <Field>
            <Label>{t("Connections")}</Label>
            <Value>{task.connections}</Value>
          </Field>
          {task.isBitTorrent ? (
            <>
              <Field>
                <Label>{t("Seeders")}</Label>
                <Value>{status?.numSeeders ?? '—'}</Value>
              </Field>
              <Field>
                <Label>{t("Share ratio")}</Label>
                <Value>{seeding.ratioText}</Value>
              </Field>
              <Field>
                <Label>{t("Share ratio target")}</Label>
                <Value>{seeding.ratioTargetText}</Value>
              </Field>
              <Field>
                <Label>{t("Seed time")}</Label>
                <Value>{seeding.durationText}</Value>
              </Field>
              <Field>
                <Label>{t("Seed time limit")}</Label>
                <Value>{seeding.limitText}</Value>
              </Field>
              <Field>
                <Label>{t("Pieces")}</Label>
                <Value>
                  {status?.numPieces
                    ? `${status.numPieces} × ${formatBytes(
                        Number(status.pieceLength ?? 0),
                      )}`
                    : '—'}
                </Value>
              </Field>
            </>
          ) : null}
        </InfoCard>

        <InfoCard>
          <CardTitle>{t("Regular")}</CardTitle>
          <Field>
            <Label>{t("Type")}</Label>
            <Value>{task.type.toUpperCase()}</Value>
          </Field>
          <Field>
            <Label>GID</Label>
            <Value title={task.id}>{task.id.slice(0, 12)}</Value>
          </Field>
          {status?.infoHash ? (
            <Field>
              <Label>{t("Info Hash")}</Label>
              <Value title={status.infoHash}>
                {status.infoHash.slice(0, 12)}
              </Value>
            </Field>
          ) : null}
          <Field>
            <Label>{t("Save directory")}</Label>
            <Value title={task.dir}>{task.dir || '—'}</Value>
          </Field>
          <Field>
            <Label>{t("Created at")}</Label>
            <Value>{formatTaskTime(task.createdAt)}</Value>
          </Field>
          <Field>
            <Label>{t("Completed at")}</Label>
            <Value>{formatTaskTime(task.finishedAt)}</Value>
          </Field>
        </InfoCard>
      </Grid>

      <TaskHistory taskId={task.id} events={events} />
    </>
  );
};
