import { t } from '../../../../../i18n';
import React from 'react';
import styled from 'styled-components';
import { Alert, StatusPill } from '../../../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../../../styles/tokens';
import type { DownloadTaskView } from '../../../types';

/** 错误诊断内容 */
const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 错误标题行 */
const Head = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

/** 错误标题 */
const Title = styled.span`
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 错误原因 */
const Reason = styled.span`
  color: var(--dl-foreground);
`;

/** 修复建议 */
const Suggestion = styled.span`
  color: var(--dl-muted-foreground);
`;

/** 技术详情 */
const Detail = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  overflow-wrap: anywhere;
`;

/** 错误诊断属性 */
export interface TaskErrorDiagnosisProps {
  /** 错误诊断结果 */
  diagnosis: NonNullable<DownloadTaskView['errorDiagnosis']>;
}

/**
 * 任务错误诊断卡片
 * @param props 诊断属性
 * @returns 诊断元素
 */
export const TaskErrorDiagnosis: React.FC<TaskErrorDiagnosisProps> = ({
  diagnosis,
}: TaskErrorDiagnosisProps) => {
  return (
    <Alert $tone={diagnosis.retryable ? 'warning' : 'error'}>
      <Body>
        <Head>
          <Title>{diagnosis.title}</Title>
          <StatusPill
            $tone={diagnosis.retryable ? 'queued' : 'neutral'}
            $compact
          >
            {diagnosis.retryable ? t("Retryable") : t("Permanent error")}
          </StatusPill>
        </Head>
        <Reason>{diagnosis.reason}</Reason>
        <Suggestion>
          {t("Suggestions:")} {diagnosis.suggestion}
        </Suggestion>
        {diagnosis.technicalDetail ? (
          <Detail title={diagnosis.technicalDetail}>
            {t("Technical details")}: {diagnosis.technicalDetail}
          </Detail>
        ) : null}
      </Body>
    </Alert>
  );
};
