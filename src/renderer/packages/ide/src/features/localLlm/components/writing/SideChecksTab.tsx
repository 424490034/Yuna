/**
 * Writing 侧栏的检查页：运行检查与发现列表。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import type { WritingCheckResult, WritingFindingType } from '../../../../../../../../shared/localLlm/writing';
import { CardTitle, FindingCard, Hint, Row } from './writingSidePanelStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 发现类型标签
export const FINDING_LABELS: Record<WritingFindingType, string> = {
  continuity: 'llm.连续性',
  character: 'llm.角色',
  timeline: 'llm.时间线',
  pov: 'llm.视角',
  tense: 'llm.时态',
  other: 'llm.其他',
};

// 检查页属性
interface SideChecksTabProps {
  checkResult: WritingCheckResult | null;
  checking: boolean;
  textHash: string;
  onRunCheck: () => void;
  onDismissFinding: (index: number) => void;
}

// 检查页
export function SideChecksTab(props: SideChecksTabProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  const visibleFindings = (props.checkResult?.findings ?? [])
    .map((finding, index) => ({ finding, index }))
    .filter(({ finding }) => !finding.dismissed);
  return (
    <>
      <Row>
        <Button size="small" loading={props.checking} disabled={props.checking} onClick={props.onRunCheck}>
          {t('llm.检查当前场景')}
        </Button>
      </Row>
      {!props.checkResult ? (
        <Hint>{t('llm.还没有检查结果。检查会对照风格、设定集、前文与状态事实，报告连续性问题。')}</Hint>
      ) : (
        <>
          {props.checkResult.textHash && props.checkResult.textHash !== props.textHash ? (
            <Hint>{t('llm.正文在检查后有修改，以下结果可能已过期，可重新检查。')}</Hint>
          ) : null}
          {visibleFindings.length === 0 ? (
            <Hint>{t('llm.检查完成：没有发现问题。')}</Hint>
          ) : (
            visibleFindings.map(({ finding, index }) => (
              <FindingCard key={`${index}-${finding.quote}`}>
                <CardTitle>
                  {t(FINDING_LABELS[finding.type])} · {finding.problem}
                </CardTitle>
                <Hint>{t('llm.引用：{{p0}}', { p0: finding.quote })}</Hint>
                {finding.conflictsWith
                  ? <Hint>{t('llm.冲突：{{p0}}', { p0: finding.conflictsWith })}</Hint>
                  : null}
                {finding.suggestion
                  ? <Hint>{t('llm.建议：{{p0}}', { p0: finding.suggestion })}</Hint>
                  : null}
                <Row>
                  <Button size="small" onClick={() => props.onDismissFinding(index)}>
                    {t('llm.忽略')}
                  </Button>
                </Row>
              </FindingCard>
            ))
          )}
        </>
      )}
    </>
  );
}
