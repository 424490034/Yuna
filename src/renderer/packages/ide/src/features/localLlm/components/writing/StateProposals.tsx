/**
 * 状态追踪窗口的建议区：逐条应用或全部应用状态变化。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { WRITING_STATE_KIND_LABELS } from '../../../../../../../../shared/localLlm/writingState';
import type { WritingStateChange } from '../../../../../../../../shared/localLlm/writingState';
import { FactRow, List, Row } from './writingStateDialogStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 建议区属性
interface StateProposalsProps {
  proposals: WritingStateChange[];
  busy: boolean;
  onApplyAll: () => void;
  onApply: (change: WritingStateChange) => void;
}

// 建议区（外层已按 proposals.length 条件渲染）
export function StateProposals(props: StateProposalsProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  return (
    <List>
      <Row>
        <Button
          size="small"
          type="primary"
          loading={props.busy}
          disabled={props.busy}
          onClick={props.onApplyAll}
        >
          {t('llm.全部应用（{{p0}}）', { p0: props.proposals.length })}
        </Button>
      </Row>
      {props.proposals.map((change, index) => (
        <FactRow key={`${change.op}-${index}`}>
          <span>
            {change.op === 'add'
              ? t('llm.新增：{{p0}} · {{p1}} · {{p2}}', {
                  p0: change.entity,
                  p1: t('llm.' + WRITING_STATE_KIND_LABELS[change.kind]),
                  p2: change.value,
                })
              : `${t('llm.结束：{{p0}}', { p0: change.factId })}${
                  change.reason ? ` ${t('llm.（{{p0}}）', { p0: change.reason })}` : ''
                }`}
          </span>
          <Button size="small" disabled={props.busy} onClick={() => props.onApply(change)}>
            {t('llm.应用')}
          </Button>
        </FactRow>
      ))}
    </List>
  );
}
