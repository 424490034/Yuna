/**
 * 状态追踪窗口的手动新增事实表单。
 */
import type { ReactElement } from 'react';
import { Button, Input, Select } from 'antd';
import type { WritingStateKind } from '../../../../../../../../shared/localLlm/writing';
import { WRITING_STATE_KIND_LABELS } from '../../../../../../../../shared/localLlm/writingState';
import { FieldWidth, Row } from './writingStateDialogStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 状态类型选项
const KIND_OPTIONS = (Object.keys(WRITING_STATE_KIND_LABELS) as WritingStateKind[]).map(
  (value) => ({ value, label: WRITING_STATE_KIND_LABELS[value] }),
);

// 新增表单草稿
export interface StateDraft {
  entity: string;
  kind: WritingStateKind;
  about: string;
  value: string;
}

// 新增表单属性
interface StateAddFormProps {
  draft: StateDraft;
  bibleOptions: { value: string; label: string }[];
  busy: boolean;
  canAdd: boolean;
  onPatch: (patch: Partial<StateDraft>) => void;
  onAdd: () => void;
}

// 手动新增表单
export function StateAddForm(props: StateAddFormProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  const { draft } = props;
  return (
    <Row>
      <FieldWidth $w={160}>
        <Select
          value={draft.entity || undefined}
          placeholder={t('llm.设定条目')}
          options={props.bibleOptions}
          disabled={props.busy}
          onChange={(value: string) => props.onPatch({ entity: value })}
        />
      </FieldWidth>
      <FieldWidth $w={110}>
        <Select
          value={draft.kind}
          options={KIND_OPTIONS.map((option) => ({
            value: option.value,
            label: t('llm.' + option.label),
          }))}
          disabled={props.busy}
          onChange={(value: WritingStateKind) => props.onPatch({ kind: value })}
        />
      </FieldWidth>
      {draft.kind === 'relationship' ? (
        <FieldWidth $w={140}>
          <Select
            value={draft.about || undefined}
            placeholder={t('llm.对象')}
            options={props.bibleOptions}
            disabled={props.busy}
            onChange={(value: string) => props.onPatch({ about: value })}
          />
        </FieldWidth>
      ) : null}
      <FieldWidth $w={200}>
        <Input
          value={draft.value}
          placeholder={t('llm.状态值（单行）')}
          disabled={props.busy}
          onChange={(event) => props.onPatch({ value: event.target.value })}
        />
      </FieldWidth>
      <Button
        type="primary"
        loading={props.busy}
        disabled={props.busy || !props.canAdd}
        onClick={props.onAdd}
      >
        {t('llm.新增事实')}
      </Button>
    </Row>
  );
}
