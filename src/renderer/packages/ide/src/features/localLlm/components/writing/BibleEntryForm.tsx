/**
 * Writing 设定集窗口的条目编辑表单。
 */
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select, Switch } from 'antd';
import type { WritingBibleKind } from '../../../../../../../../shared/localLlm/writing';
import { Field, Hint, Row } from './writingBibleDialogStyled';
import { KIND_OPTIONS } from './writingBibleDialogHelpers';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 表单草稿
export interface BibleDraft {
  name: string;
  kind: WritingBibleKind;
  aliases: string;
  triggers: string;
  priority: number;
  always: boolean;
  body: string;
}

// 表单属性
interface BibleEntryFormProps {
  draft: BibleDraft;
  problems: string[];
  message: string | null;
  busy: boolean;
  assistBusy: boolean;
  options: string[] | null;
  onPatch: (patch: Partial<BibleDraft>) => void;
  onSuggestOptions: () => void;
  onApplyOption: (option: string) => void;
  onSave: () => void;
  onDelete: () => void;
}

// 条目编辑表单
export function BibleEntryForm(props: BibleEntryFormProps): ReactElement {
  const { draft } = props;
  // 翻译函数
  const t = useLocalLlmT();
  return (
    <>
      <Field>
        <span>{t('llm.名称')}</span>
        <Input value={draft.name} onChange={(event) => props.onPatch({ name: event.target.value })} />
      </Field>
      <Row>
        <Field>
          <span>{t('llm.类型')}</span>
          <Select
            value={draft.kind}
            options={KIND_OPTIONS.map((option) => ({ ...option, label: t('llm.' + option.label) }))}
            onChange={(value: WritingBibleKind) => props.onPatch({ kind: value })}
          />
        </Field>
        <Field>
          <span>{t('llm.优先级（0–100）')}</span>
          <InputNumber
            value={draft.priority}
            min={0}
            max={100}
            onChange={(value) => props.onPatch({ priority: typeof value === 'number' ? value : 50 })}
          />
        </Field>
        <Field>
          <span>{t('llm.每次请求都带上')}</span>
          <Switch checked={draft.always} onChange={(checked) => props.onPatch({ always: checked })} />
        </Field>
      </Row>
      <Field>
        <span>{t('llm.别名（逗号分隔）')}</span>
        <Input value={draft.aliases} onChange={(event) => props.onPatch({ aliases: event.target.value })} />
      </Field>
      <Field>
        <span>{t('llm.触发词（逗号分隔）')}</span>
        <Input value={draft.triggers} onChange={(event) => props.onPatch({ triggers: event.target.value })} />
      </Field>
      <Field>
        <span>{t('llm.正文')}</span>
        <Input.TextArea rows={6} value={draft.body} onChange={(event) => props.onPatch({ body: event.target.value })} />
      </Field>
      <Row>
        <Button size="small" loading={props.assistBusy} disabled={props.assistBusy} onClick={props.onSuggestOptions}>
          {t('llm.三种描述备选')}
        </Button>
      </Row>
      {(props.options ?? []).map((option, index) => (
        <Row key={`${index}-${option.slice(0, 12)}`}>
          <span>{option}</span>
          <Button size="small" onClick={() => props.onApplyOption(option)}>
            {t('llm.采用')}
          </Button>
        </Row>
      ))}
      {props.problems.length > 0 ? <Hint>{props.problems.join(' ')}</Hint> : null}
      <Row>
        <Button type="primary" loading={props.busy} disabled={props.busy} onClick={props.onSave}>
          {t('llm.保存条目')}
        </Button>
        <Button danger loading={props.busy} disabled={props.busy} onClick={props.onDelete}>
          {t('llm.删除条目')}
        </Button>
        {props.message ? <Hint>{props.message}</Hint> : null}
      </Row>
    </>
  );
}
