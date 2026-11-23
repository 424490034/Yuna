import { t } from '../../../../i18n';
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';
import { StatusPill } from '../../../../components/ui/Feedback';
import { formatBytes, formatDuration, formatSpeed } from '../../utils';
import type { DownloadTaskView } from '../../types';

/** 容器 */
const Root = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow: auto;
`;

/** 指标网格 */
const Metrics = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 8px;
`;

/** 指标卡 */
const Metric = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dl-muted) 60%, transparent);
`;

/** 指标标签 */
const MetricLabel = styled.span`
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
`;

/** 指标值 */
const MetricValue = styled.span`
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  font-variant-numeric: tabular-nums;
`;

/** 任务列表 */
const TaskList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  padding: 8px;
`;

/** 任务行 */
const TaskRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: ${DownloaderTheme.fontSize.small};
`;

/** 任务名称 */
const TaskName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 属性 */
export interface MultiSelectionSummaryProps {
  /** 已选任务 */
  tasks: DownloadTaskView[];
}

/**
 * 多选任务摘要
 * @param props 摘要属性
 * @returns 摘要元素
 */
export const MultiSelectionSummary: React.FC<MultiSelectionSummaryProps> = ({
  tasks,
}: MultiSelectionSummaryProps) => {
  /** 汇总数据 */
  const summary = useMemo(() => {
    const totalBytes = tasks.reduce((sum, task) => sum + task.totalBytes, 0);
    const completedBytes = tasks.reduce(
      (sum, task) => sum + task.completedBytes,
      0,
    );
    const remainingBytes = tasks.reduce(
      (sum, task) => sum + Math.max(0, task.totalBytes - task.completedBytes),
      0,
    );
    const downloadSpeed = tasks.reduce(
      (sum, task) => sum + task.downloadSpeed,
      0,
    );
    const uploadSpeed = tasks.reduce((sum, task) => sum + task.uploadSpeed, 0);
    const active = tasks.filter(
      (task) => task.status === 'active',
    ).length;
    const paused = tasks.filter(
      (task) => task.status === 'paused' || task.status === 'waiting',
    ).length;
    const completed = tasks.filter(
      (task) => task.status === 'complete',
    ).length;
    const error = tasks.filter((task) => task.status === 'error').length;
    // 最长剩余时间只统计仍在进行且提供 ETA 的任务，避免累加造成误导
    const longestEta = tasks.reduce<number | null>((current, task) => {
      if (task.status !== 'active' || task.etaSeconds === null) {
        return current;
      }
      return current === null
        ? task.etaSeconds
        : Math.max(current, task.etaSeconds);
    }, null);
    return {
      totalBytes,
      completedBytes,
      remainingBytes,
      downloadSpeed,
      uploadSpeed,
      active,
      paused,
      completed,
      error,
      longestEta,
    };
  }, [tasks]);

  return (
    <Root>
      <Metrics>
        <Metric>
          <MetricLabel>{t("Task count")}</MetricLabel>
          <MetricValue>{tasks.length}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t("Total size")}</MetricLabel>
          <MetricValue>{formatBytes(summary.totalBytes)}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t("Downloaded")}</MetricLabel>
          <MetricValue>{formatBytes(summary.completedBytes)}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t("Remaining size")}</MetricLabel>
          <MetricValue>{formatBytes(summary.remainingBytes)}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t("Download speed")}</MetricLabel>
          <MetricValue>{formatSpeed(summary.downloadSpeed)}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t("Upload speed")}</MetricLabel>
          <MetricValue>{formatSpeed(summary.uploadSpeed)}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t("Longest remaining time")}</MetricLabel>
          <MetricValue>{formatDuration(summary.longestEta)}</MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t("Status distribution")}</MetricLabel>
          <MetricValue>
            {t("In progress")} {summary.active} {t(" · Waiting")} {summary.paused}
          </MetricValue>
        </Metric>
        <Metric>
          <MetricLabel>{t("Completed / Failed")}</MetricLabel>
          <MetricValue>
            {summary.completed} / {summary.error}
          </MetricValue>
        </Metric>
      </Metrics>
      <TaskList>
        {tasks.map((task) => (
          <TaskRow key={task.id}>
            <TaskName title={task.name}>{task.name}</TaskName>
            <StatusPill $tone={task.tone} $compact>
              {task.statusText}
            </StatusPill>
          </TaskRow>
        ))}
      </TaskList>
    </Root>
  );
};
