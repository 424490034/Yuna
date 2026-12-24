/**
 * Writing 设定集窗口的新建与建议区。
 */
import type { ReactElement } from 'react';
import { Button, Input, Select } from 'antd';
import type { WritingBibleKind } from '../../../../../../../../shared/localLlm/writing';
import { Hint, KindSelectWrap, Row } from './writingBibleDialogStyled';
import { KIND_OPTIONS } from './writingBibleDialogHelpers';

// 新建与建议区属性
interface BibleCreateRowProps {
  newName: string;
  newKind: WritingBibleKind;
  busy: boolean;
  assistBusy: boolean;
  cards: { name: string; line: string }[] | null;
  onName: (value: string) => void;
  onKind: (value: WritingBibleKind) => void;
  onCreate: () => void;
  onSuggest: () => void;
  onAddCard: (card: { name: string; line: string }) => void;
}

// 新建条目与按故事建议
export function BibleCreateRow(props: BibleCreateRowProps): ReactElement {
  return (
    <>
      <Row>
        <Input
          value={props.newName}
          placeholder="新设定条目名称"
          disabled={props.busy}
          onChange={(event) => props.onName(event.target.value)}
        />
        <KindSelectWrap>
          <Select
            value={props.newKind}
            options={KIND_OPTIONS}
            disabled={props.busy}
            onChange={(value: WritingBibleKind) => props.onKind(value)}
          />
        </KindSelectWrap>
        <Button loading={props.busy} disabled={props.busy || !props.newName.trim()} onClick={props.onCreate}>
          新建条目
        </Button>
      </Row>
      <Row>
        <Button size="small" loading={props.assistBusy} disabled={props.assistBusy} onClick={props.onSuggest}>
          按故事建议条目
        </Button>
        {props.cards && props.cards.length === 0 ? <Hint>没有给出建议。</Hint> : null}
      </Row>
      {(props.cards ?? []).map((card) => (
        <Row key={card.name}>
          <span>
            {card.name}：{card.line}
          </span>
          <Button size="small" disabled={props.busy} onClick={() => props.onAddCard(card)}>
            加入
          </Button>
        </Row>
      ))}
    </>
  );
}
