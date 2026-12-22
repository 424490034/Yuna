/**
 * 状态追踪窗口的建议区：逐条应用或全部应用状态变化。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { WRITING_STATE_KIND_LABELS } from '../../../../../../../../shared/localLlm/writingState';
import type { WritingStateChange } from '../../../../../../../../shared/localLlm/writingState';
import { FactRow, List, Row } from './writingStateDialogStyled';

// 建议区属性
interface StateProposalsProps {
  proposals: WritingStateChange[];
  busy: boolean;
  onApplyAll: () => void;
  onApply: (change: WritingStateChange) => void;
}

// 建议区
export function StateProposals(props: StateProposalsProps): ReactElement {
  if (props.proposals.length === 0) {
    return null;
  }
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
          全部应用（{props.proposals.length}）
        </Button>
      </Row>
      {props.proposals.map((change, index) => (
        <FactRow key={`${change.op}-${index}`}>
          <span>
            {change.op === 'add'
              ? `新增：${change.entity} · ${WRITING_STATE_KIND_LABELS[change.kind]} · ${change.value}`
              : `结束：${change.factId}${change.reason ? `（${change.reason}）` : ''}`}
          </span>
          <Button size="small" disabled={props.busy} onClick={() => props.onApply(change)}>
            应用
          </Button>
        </FactRow>
      ))}
    </List>
  );
}
