/**
 * 写作向导第一步：故事设定表单。
 */
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select, Switch } from 'antd';
import type { WritingGuidedState } from '../../../../../../../../shared/localLlm/writing';
import {
  canonRulesText,
  canonRulesFromText,
  GUIDED_QUESTIONS_PER_ROUND,
} from '../../../../../../../../shared/localLlm/writingGuided';
import { Field, Row, SelectWidth } from './writingGuidedDialogStyled';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 设定步属性
interface GuidedSettingsStepProps {
  guided: WritingGuidedState;
  modelChoices: { id: string; name: string }[];
  busy: boolean;
  onPatch: (patch: Partial<WritingGuidedState['settings']>) => void;
  onSubmit: () => void;
}

// 设定表单
export function GuidedSettingsStep(props: GuidedSettingsStepProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  const { guided, onPatch } = props;
  const settings = guided.settings;
  return (
    <>
      <Field>
        <span>{t('llm.题材')}</span>
        <Input value={settings.genre} onChange={(event) => onPatch({ genre: event.target.value })} />
      </Field>
      <Field>
        <span>{t('llm.前提 / 故事讲什么')}</span>
        <Input.TextArea
          rows={3}
          value={settings.premise}
          onChange={(event) => onPatch({ premise: event.target.value })}
        />
      </Field>
      <Field>
        <span>{t('llm.基调')}</span>
        <Input value={settings.tone} onChange={(event) => onPatch({ tone: event.target.value })} />
      </Field>
      <Field>
        <span>{t('llm.视角与时态')}</span>
        <Input
          value={settings.pov}
          placeholder={t('llm.例如：第三人称有限视角，过去时')}
          onChange={(event) => onPatch({ pov: event.target.value })}
        />
      </Field>
      <Field>
        <span>{t('llm.风格说明')}</span>
        <Input.TextArea
          rows={2}
          value={settings.style}
          onChange={(event) => onPatch({ style: event.target.value })}
        />
      </Field>
      <Row>
        <Field>
          <span>{t('llm.长度')}</span>
          <SelectWidth>
            <Select
              value={settings.length ?? 'novel'}
              options={[
                { value: 'short', label: t('llm.短篇') },
                { value: 'novella', label: t('llm.中篇') },
                { value: 'novel', label: t('llm.长篇') },
              ]}
              onChange={(value: 'short' | 'novella' | 'novel') => onPatch({ length: value })}
            />
          </SelectWidth>
        </Field>
        <Field>
          <span>{t('llm.规划方式')}</span>
          <SelectWidth>
            <Select
              value={settings.planning ?? 'chapters'}
              options={[
                { value: 'chapters', label: t('llm.先章节，再逐章场景') },
                { value: 'full', label: t('llm.一次规划全部') },
              ]}
              onChange={(value: 'chapters' | 'full') => onPatch({ planning: value })}
            />
          </SelectWidth>
        </Field>
      </Row>
      <Field>
        <span>{t('llm.规划模型（章节 / 场景 / 辅助用；留空 = 项目模型）')}</span>
        <SelectWidth>
          <Select
            allowClear
            value={settings.planModelId ?? undefined}
            placeholder={t('llm.使用项目模型')}
            options={props.modelChoices.map((model) => ({ value: model.id, label: model.name }))}
            onChange={(value?: string) => onPatch({ planModelId: value ?? null })}
          />
        </SelectWidth>
      </Field>
      <Row>
        <Field>
          <span>{t('llm.章节数（留空 = 长度默认）')}</span>
          <InputNumber
            min={1}
            max={100}
            value={settings.chapters ?? undefined}
            onChange={(value) => onPatch({ chapters: typeof value === 'number' ? value : null })}
          />
        </Field>
        <Field>
          <span>{t('llm.每章场景数（1–12）')}</span>
          <InputNumber
            min={1}
            max={12}
            value={settings.scenesPerChapter ?? undefined}
            onChange={(value) =>
              onPatch({ scenesPerChapter: typeof value === 'number' ? value : null })
            }
          />
        </Field>
        <Field>
          <span>{t('llm.每场景字数（300–10000）')}</span>
          <InputNumber
            min={300}
            max={10000}
            step={100}
            value={settings.wordsPerScene ?? undefined}
            onChange={(value) => onPatch({ wordsPerScene: typeof value === 'number' ? value : null })}
          />
        </Field>
      </Row>
      <Field>
        <span>{t('llm.既定设定规则（每行一条，最多 50 条）')}</span>
        <Input.TextArea
          rows={3}
          value={canonRulesText(settings.canonRules ?? [])}
          onChange={(event) => onPatch({ canonRules: canonRulesFromText(event.target.value) })}
        />
      </Field>
      <Row>
        <Field>
          <span>{t('llm.书名作者（可空）')}</span>
          <Input
            value={settings.bookAuthor ?? ''}
            onChange={(event) => onPatch({ bookAuthor: event.target.value || null })}
          />
        </Field>
        <Field>
          <span>{t('llm.语言标签')}</span>
          <Input
            value={settings.bookLanguage ?? ''}
            placeholder="en / zh / pt-BR"
            onChange={(event) => onPatch({ bookLanguage: event.target.value || null })}
          />
        </Field>
        <Field>
          <span>
            {t('llm.每轮提问数（{{p0}}–{{p1}}）', {
              p0: GUIDED_QUESTIONS_PER_ROUND.min,
              p1: GUIDED_QUESTIONS_PER_ROUND.max,
            })}
          </span>
          <InputNumber
            min={GUIDED_QUESTIONS_PER_ROUND.min}
            max={GUIDED_QUESTIONS_PER_ROUND.max}
            value={settings.questionsPerRound ?? undefined}
            onChange={(value) =>
              onPatch({ questionsPerRound: typeof value === 'number' ? value : null })
            }
          />
        </Field>
      </Row>
      <Row>
        <span>{t('llm.跳过场景提问直接写作')}</span>
        <Switch
          checked={settings.skipQuestions === true}
          onChange={(checked) => onPatch({ skipQuestions: checked })}
        />
      </Row>
      <Row>
        <Button type="primary" loading={props.busy} disabled={props.busy} onClick={props.onSubmit}>
          {t('llm.保存设定并生成章节规划')}
        </Button>
      </Row>
    </>
  );
}
