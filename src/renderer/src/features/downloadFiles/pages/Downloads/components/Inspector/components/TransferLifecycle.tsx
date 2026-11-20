import { t } from '../../../../../i18n';
import React, { useMemo } from 'react';
import styled from 'styled-components';
import type { TaskStatus } from '../../../../../../../apis/aria2/query';
import type { DownloadTaskView } from '../../../types';
import { DownloaderTheme } from '../../../../../styles/tokens';
import { formatBytes, formatDuration } from '../../../utils';
import { buildLifecycleMetrics } from '../utils/lifecycle';

/** 信息卡 */
const Card = styled.div`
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

/** 空态文本 */
const EmptyText = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 生命周期传输属性 */
export interface TransferLifecycleProps {
  /** 任务视图 */
  task: DownloadTaskView;
  /** 任务状态 */
  status?: TaskStatus;
}

/**
 * 生命周期传输卡
 * 展示累计下载、累计上传与活动时长，缺失数据明确标注
 * @param props 生命周期属性
 * @returns 生命周期卡片
 */
export const TransferLifecycle: React.FC<TransferLifecycleProps> = ({
  task,
  status,
}: TransferLifecycleProps) => {
  // 生命周期指标
  const metrics = useMemo(
    () => buildLifecycleMetrics(task, status),
    [status, task],
  );

  const hasAnyData =
    metrics.downloadedBytes !== null ||
    metrics.uploadedBytes !== null ||
    metrics.activeSeconds !== null;

  return (
    <Card>
      <CardTitle>{t("Lifetime transfer")}</CardTitle>
      {hasAnyData ? (
        <>
          <Field>
            <Label>{t("Total downloaded")}</Label>
            <Value>
              {metrics.downloadedBytes === null
                ? '—'
                : formatBytes(metrics.downloadedBytes)}
            </Value>
          </Field>
          <Field>
            <Label>{t("Total uploaded")}</Label>
            <Value>
              {metrics.uploadedBytes === null
                ? '—'
                : formatBytes(metrics.uploadedBytes)}
            </Value>
          </Field>
          <Field>
            <Label>{t("Active duration")}</Label>
            <Value>{formatDuration(metrics.activeSeconds)}</Value>
          </Field>
        </>
      ) : (
        <EmptyText>{t("Lifetime transfer data unavailable")}</EmptyText>
      )}
    </Card>
  );
};
