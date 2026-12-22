/**
 * Writing 侧栏的检查页：运行检查与发现列表。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import type { WritingCheckResult, WritingFindingType } from '../../../../../../../../shared/localLlm/writing';
import { CardTitle, FindingCard, Hint, Row } from './writingSidePanelStyled';

// 发现类型标签
export const FINDING_LABELS: Record<WritingFindingType, string> = {
  continuity: '连续性',
  character: '角色',
  timeline: '时间线',
  pov: '视角',
  tense: '时态',
  other: '其他',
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
  const visibleFindings = (props.checkResult?.findings ?? [])
    .map((finding, index) => ({ finding, index }))
    .filter(({ finding }) => !finding.dismissed);
  return (
    <>
      <Row>
        <Button size="small" loading={props.checking} disabled={props.checking} onClick={props.onRunCheck}>
          检查当前场景
        </Button>
      </Row>
      {!props.checkResult ? (
        <Hint>还没有检查结果。检查会对照风格、设定集、前文与状态事实，报告连续性问题。</Hint>
      ) : (
        <>
          {props.checkResult.textHash && props.checkResult.textHash !== props.textHash ? (
            <Hint>正文在检查后有修改，以下结果可能已过期，可重新检查。</Hint>
          ) : null}
          {visibleFindings.length === 0 ? (
            <Hint>检查完成：没有发现问题。</Hint>
          ) : (
            visibleFindings.map(({ finding, index }) => (
              <FindingCard key={`${index}-${finding.quote}`}>
                <CardTitle>
                  {FINDING_LABELS[finding.type]} · {finding.problem}
                </CardTitle>
                <Hint>引用：{finding.quote}</Hint>
                {finding.conflictsWith ? <Hint>冲突：{finding.conflictsWith}</Hint> : null}
                {finding.suggestion ? <Hint>建议：{finding.suggestion}</Hint> : null}
                <Row>
                  <Button size="small" onClick={() => props.onDismissFinding(index)}>
                    忽略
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
