/**
 * 状态追踪窗口的事实列表：展示、结束与删除状态事实。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import type { WritingStateFact } from '../../../../../../../../shared/localLlm/writing';
import { WRITING_STATE_KIND_LABELS } from '../../../../../../../../shared/localLlm/writingState';
import { FactRow, Hint, List } from './writingStateDialogStyled';

// 事实列表属性
interface StateFactsListProps {
  facts: WritingStateFact[];
  names: Map<string, string>;
  activeIds: Set<string>;
  busy: boolean;
  onEnd: (fact: WritingStateFact) => void;
  onDelete: (fact: WritingStateFact) => void;
}

// 事实列表
export function StateFactsList(props: StateFactsListProps): ReactElement {
  return (
    <List>
      {props.facts.length === 0 ? (
        <Hint>还没有状态事实。</Hint>
      ) : (
        props.facts.map((fact) => (
          <FactRow key={fact.id}>
            <span>
              {props.names.get(fact.entity) ?? fact.entity} · {WRITING_STATE_KIND_LABELS[fact.kind]} ·{' '}
              {fact.value}
              {fact.until ? '（已结束）' : props.activeIds.has(fact.id) ? '（当前生效）' : ''}
            </span>
            {!fact.until && props.activeIds.has(fact.id) ? (
              <Button size="small" disabled={props.busy} onClick={() => props.onEnd(fact)}>
                结束于当前场景
              </Button>
            ) : null}
            <Button size="small" danger disabled={props.busy} onClick={() => props.onDelete(fact)}>
              删除
            </Button>
          </FactRow>
        ))
      )}
    </List>
  );
}
