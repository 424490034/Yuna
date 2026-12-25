/**
 * Writing 编辑器的生成结果面板：任务状态、结果文本与应用操作。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import type { WritingJob } from '../../../../../../../../shared/localLlm/writing';
import { ErrorText, Hint, ResultArea, ResultBox, Row } from './writingEditorStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 结果面板属性
interface WritingResultPanelProps {
  job: WritingJob | null;
  message: string | null;
  error: string | null;
  applying: boolean;
  applyingText: boolean;
  onApplySummary: () => void;
  onApplyResult: (mode: 'append' | 'replace') => void;
  onClearJob: () => void;
}

// 生成结果面板
export function WritingResultPanel(props: WritingResultPanelProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  const { job } = props;
  return (
    <ResultArea>
      {job ? (
        <Hint>
          {t('llm.任务状态：{{p0}}', { p0: job.status })}
          {job.error ? ` · ${job.error}` : ''}
          {job.warnings.length ? ` · ${job.warnings.join(' ')}` : ''}
        </Hint>
      ) : null}
      {job?.status === 'done' && job.text ? (
        <>
          <ResultBox aria-label={t('llm.模型生成的正文')}>{job.text}</ResultBox>
          {job.kind === 'summarizeScene' || job.kind === 'summarizeChapter' ? (
            <Row>
              <Button
                type="primary"
                size="small"
                loading={props.applying}
                disabled={props.applying}
                onClick={props.onApplySummary}
              >
                {job.kind === 'summarizeScene' ? t('llm.写入场景概要') : t('llm.写入章节概要')}
              </Button>
              <Button size="small" onClick={props.onClearJob}>
                {t('llm.放弃')}
              </Button>
            </Row>
          ) : (
            <Row>
              <Button
                type="primary"
                size="small"
                loading={props.applyingText}
                disabled={props.applyingText}
                onClick={() => props.onApplyResult('append')}
              >
                {t('llm.追加到正文')}
              </Button>
              <Button
                size="small"
                loading={props.applyingText}
                disabled={props.applyingText}
                onClick={() => props.onApplyResult('replace')}
              >
                {t('llm.替换正文')}
              </Button>
              <Button size="small" onClick={props.onClearJob}>
                {t('llm.放弃')}
              </Button>
            </Row>
          )}
        </>
      ) : null}
      {props.message ? <Hint>{props.message}</Hint> : null}
      {props.error ? <ErrorText>{props.error}</ErrorText> : null}
    </ResultArea>
  );
}
