import { t } from '../../../i18n';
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
            {t("Cancel migration")}
          </DownloaderButton>
        )}
      </SectionTitleRow>
      <DownloaderProgress
        percent={percent}
        tone={report.stage === 'failed' ? 'error' : 'downloading'}
        ariaLabel={t("Migration progress")}
      />
      <ProgressSummary>
        <span>
          {t("Processed")} {report.processed} / {report.total}{t(", imported")} {report.imported}
        </span>
        <ProgressValue>{percent}%</ProgressValue>
      </ProgressSummary>
      {report.backupCreated ? (
        <Hint>
          {t("Backed up legacy data")}
          {report.backupPath ? `: ${report.backupPath}` : ''}
        </Hint>
      ) : null}
      <Hint>
        {t("Imported tasks stay paused and do not start automatically; activate them one by one after checking the files.")}
      </Hint>
      {report.stage === 'failed' ? (
        <Alert $tone="error">
          {t("Migration interrupted; unprocessed items were marked as failed. Scan again and retry.")}
        </Alert>
      ) : null}
      {report.stage === 'cancelled' ? (
        <Alert $tone="warning">{t("Migration cancelled; unprocessed items were not imported.")}</Alert>
      ) : null}
      {failed.length > 0 ? (
        <MetaText>{t("Failed")} {failed.length} {t("items; the remaining entries are unaffected")}</MetaText>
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
                    ? t("Activated")
                    : REASON_LABELS[item.reason]}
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
                    {t("Activate")}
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
