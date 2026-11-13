import React from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  Alert,
  DownloaderProgress,
} from '../../../components/ui/Feedback';
import type { LegacyImportReport } from '../types';
import {
  OUTCOME_LABELS,
  progressPercent,
  REASON_LABELS,
  STAGE_LABELS,
} from '../utils';
import {
  ActionRow,
  Hint,
  MetaText,
  ProgressSummary,
  ProgressValue,
  ResultList,
  ResultName,
  ResultRow,
  ResultStatus,
  Section,
  SectionTitle,
  SectionTitleRow,
} from './styles';

/** 运行面板属性 */
export interface RunPanelProps {
  /** 迁移报告 */
  report: LegacyImportReport;
  /** 忙碌状态 */
  busy: 'cancel' | null;
  /** 正在激活的任务 */
  activatingTaskId: string | null;
  /** 取消运行 */
  onCancel: () => void;
  /** 激活任务 */
  onActivate: (taskId: string) => void;
}

/** 终态阶段集合 */
const TERMINAL_STAGES = new Set(['completed', 'cancelled', 'failed']);

/**
 * 迁移进度与结果面板
 * @param props 面板属性
 * @returns 面板元素
 */
export const RunPanel: React.FC<RunPanelProps> = ({
  report,
  busy,
  activatingTaskId,
  onCancel,
  onActivate,
}: RunPanelProps) => {
  const terminal = TERMINAL_STAGES.has(report.stage);
  const percent = progressPercent(report.processed, report.total);
  const failed = report.items.filter((item) => item.outcome === 'failed');
  return (
    <Section>
      <SectionTitleRow>
        <SectionTitle>{STAGE_LABELS[report.stage]}</SectionTitle>
        {terminal ? null : (
          <DownloaderButton
            size="sm"
            variant="outline"
            loading={busy === 'cancel'}
            onClick={onCancel}
          >
            取消迁移
          </DownloaderButton>
        )}
      </SectionTitleRow>
      <DownloaderProgress
        percent={percent}
        tone={report.stage === 'failed' ? 'error' : 'downloading'}
        ariaLabel="迁移进度"
      />
      <ProgressSummary>
        <span>
          已处理 {report.processed} / {report.total}，已导入 {report.imported}
        </span>
        <ProgressValue>{percent}%</ProgressValue>
      </ProgressSummary>
      {report.backupCreated ? (
        <Hint>
          已备份旧版数据{report.backupPath ? `：${report.backupPath}` : ''}
        </Hint>
      ) : null}
      <Hint>
        导入任务默认保持暂停，不会自动开始；确认文件无误后可逐项激活。
      </Hint>
      {report.stage === 'failed' ? (
        <Alert $tone="error">
          迁移中断，未处理条目已标记失败。请重新扫描后重试。
        </Alert>
      ) : null}
      {report.stage === 'cancelled' ? (
        <Alert $tone="warning">迁移已取消，未处理条目未导入。</Alert>
      ) : null}
      {failed.length > 0 ? (
        <MetaText>失败 {failed.length} 项，其余条目不受影响</MetaText>
      ) : null}
      <ResultList>
        {report.items.map((item) => {
          const taskId = item.taskId;
          const imported = item.outcome === 'imported' && Boolean(taskId);
          const canActivate = imported && item.activation !== 'active';
          return (
            <ResultRow key={item.itemId}>
              <ResultStatus
                $tone={
                  item.outcome === 'imported'
                    ? 'ok'
                    : item.outcome === 'failed'
                      ? 'error'
                      : 'muted'
                }
              >
                {OUTCOME_LABELS[item.outcome]}
              </ResultStatus>
              <ResultName title={item.name}>{item.name}</ResultName>
              <MetaText>
                {item.outcome === 'failed' || item.outcome === 'skipped'
                  ? REASON_LABELS[item.reason]
                  : item.activation === 'active'
                    ? '已激活'
                    : '暂停'}
              </MetaText>
              {canActivate && taskId ? (
                <ActionRow>
                  <DownloaderButton
                    size="xs"
                    variant="outline"
                    loading={activatingTaskId === taskId}
                    disabled={activatingTaskId !== null}
                    onClick={() => onActivate(taskId)}
                  >
                    激活
                  </DownloaderButton>
                </ActionRow>
              ) : null}
            </ResultRow>
          );
        })}
      </ResultList>
    </Section>
  );
};
