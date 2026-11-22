import { t } from '../../i18n';
import React from 'react';
import type { DownloadInputLine } from '../../../../../../shared/lib/download-source-input';
import type { SourceCorrection } from '../../../../../../shared/schemas/download-source';
import { DownloaderButton } from '../ui/Button';
import {
  DiagnosticLine,
  DiagnosticPanel,
  DiagnosticPreview,
  DiagnosticReason,
  DiagnosticRow,
  DiagnosticSummary,
} from './styles';
import {
  SOURCE_CORRECTION_LABELS,
  SOURCE_REASON_MESSAGES,
} from './sourceMessages';

/** 诊断组件属性 */
export interface UrlDiagnosticsProps {
  /** 逐行分析结果 */
  lines: DownloadInputLine[];
  /** 是否禁用修正 */
  disabled?: boolean;
  /** 应用修正 */
  onCorrect: (line: DownloadInputLine, correction: SourceCorrection) => void;
}

/** 最多直接展示的诊断条数 */
const MAX_VISIBLE_DIAGNOSTICS = 8;

/**
 * 链接输入诊断面板
 * @param props 诊断属性
 * @returns 诊断元素
 */
export const UrlDiagnostics: React.FC<UrlDiagnosticsProps> = ({
  lines,
  disabled,
  onCorrect,
}: UrlDiagnosticsProps) => {
  if (lines.length === 0) {
    return null;
  }
  const accepted = lines.filter((line) => line.valid).length;
  const needsCorrection = lines.filter(
    (line) => line.analysis.status === 'needsCorrection',
  ).length;
  const rejected = lines.filter(
    (line) => line.analysis.status === 'rejected',
  ).length;
  const problems = lines.filter((line) => !line.valid);
  const visible = problems.slice(0, MAX_VISIBLE_DIAGNOSTICS);

  return (
    <DiagnosticPanel role="list" aria-label={t('Link line errors')}>
      <DiagnosticSummary>
        <span>{t('Ready to submit {0} items', { '0': accepted })}</span>
        <span>{t('Needs fixing {0} items', { '0': needsCorrection })}</span>
        <span>{t('Rejected {0} items', { '0': rejected })}</span>
      </DiagnosticSummary>
      {visible.map((line) => {
        const corrections =
          line.analysis.status === 'needsCorrection'
            ? line.analysis.corrections
            : [];
        const reason =
          line.analysis.status === 'accepted'
            ? ''
            : SOURCE_REASON_MESSAGES[line.analysis.diagnostic.reason];
        return (
          <DiagnosticRow
            key={`${line.line}:${line.raw}`}
            role="listitem"
            aria-label={t('Line {0} error', { '0': line.line + 1 })}
          >
            <DiagnosticLine>
              {t('Line {0}', { '0': line.line + 1 })}
            </DiagnosticLine>
            <DiagnosticReason>{reason}</DiagnosticReason>
            {corrections.map((correction) => (
              <DownloaderButton
                key={correction.action}
                size="xs"
                variant="outline"
                disabled={disabled}
                onClick={() => onCorrect(line, correction)}
              >
                {SOURCE_CORRECTION_LABELS[correction.action]}
              </DownloaderButton>
            ))}
            {corrections[0] ? (
              <DiagnosticPreview title={corrections[0].url}>
                {corrections[0].url}
              </DiagnosticPreview>
            ) : null}
          </DiagnosticRow>
        );
      })}
      {problems.length > visible.length ? (
        <DiagnosticSummary>
          <span>
            {t('and {0} more issues not shown', {
              '0': problems.length - visible.length,
            })}
          </span>
        </DiagnosticSummary>
      ) : null}
    </DiagnosticPanel>
  );
};
