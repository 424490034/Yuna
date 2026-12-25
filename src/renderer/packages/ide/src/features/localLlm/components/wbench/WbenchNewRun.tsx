/**
 * 写作基准新建运行表单：标签、提示词、候选（模型 + 温度）、种子数、最大 token。
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select } from 'antd';
import { localLlmApi } from '../../apis/localLlmApi';
import styled from 'styled-components';
import type {
  BenchCandidate,
  BenchPrompt,
} from '../../../../../../../../shared/localLlm/writingBench';
import { BUILTIN_PROMPTS, randomSeeds } from '../../../../../../../../shared/localLlm/writingBench';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { useLocalLlmT } from '../../i18n/useLocalLlmT';

// 字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 表单纵向区块
const FormStack = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 12px;
`;

// 提示
const Hint = styled.div`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 模型选项
export interface WbenchModelOption {
  id: string;
  name: string;
}

// 新建运行属性
interface WbenchNewRunProps {
  models: WbenchModelOption[];
  busy: boolean;
  onCreate: (input: {
    label: string;
    prompts: BenchPrompt[];
    candidates: BenchCandidate[];
    seeds: number[];
    maxTokens: number;
  }) => void;
}

// 新建运行表单
export function WbenchNewRun(props: WbenchNewRunProps): ReactElement {
  // 翻译函数
  const t = useLocalLlmT();
  // 标签
  const [label, setLabel] = useState('');
  // 选中的提示词 id
  const [promptIds, setPromptIds] = useState<string[]>(['builtin-1']);
  // 选中的候选模型
  const [candidateModelIds, setCandidateModelIds] = useState<string[]>([]);
  // 温度
  const [temperature, setTemperature] = useState(0.8);
  // 种子数
  const [seedCount, setSeedCount] = useState(1);
  // 最大 token
  const [maxTokens, setMaxTokens] = useState(600);
  // 已保存的自定义提示词列表
  const [customPrompts, setCustomPrompts] = useState<BenchPrompt[]>([]);
  // 新自定义提示词表单
  const [newPromptTitle, setNewPromptTitle] = useState('');
  const [newPromptText, setNewPromptText] = useState('');
  const [savingPrompt, setSavingPrompt] = useState(false);

  // 读取已持久化的自定义提示词
  useEffect(() => {
    let alive = true;
    localLlmApi.wbenchPrompts()
      .then((list) => { if (alive) setCustomPrompts(list); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  // 保存新自定义提示词并加入本次选择
  const addCustomPrompt = async (): Promise<void> => {
    if (!newPromptTitle.trim() || !newPromptText.trim() || savingPrompt) return;
    setSavingPrompt(true);
    try {
      const draft: BenchPrompt = {
        id: `custom-${Date.now().toString(36)}`,
        title: newPromptTitle.trim(),
        text: newPromptText.trim(),
        builtin: false,
      };
      const saved = await localLlmApi.wbenchSavePrompts([...customPrompts, draft]);
      setCustomPrompts(saved);
      if (saved.some((p) => p.id === draft.id)) {
        setPromptIds((prev) => [...new Set([...prev, draft.id])]);
        setNewPromptTitle('');
        setNewPromptText('');
      }
    } catch {
      // 保存失败保持表单内容供重试
    } finally {
      setSavingPrompt(false);
    }
  };

  // 提示词选项
  const promptOptions = useMemo(
    () => [...BUILTIN_PROMPTS, ...customPrompts].map((prompt) => ({
      value: prompt.id,
      label: prompt.builtin ? prompt.title : t('llm.{{p0}}（自定义）', { p0: prompt.title }),
    })),
    [customPrompts, t],
  );

  // 提交
  const submit = (): void => {
    const prompts = [...BUILTIN_PROMPTS, ...customPrompts].filter((prompt) => promptIds.includes(prompt.id));
    const candidates: BenchCandidate[] = candidateModelIds.map((modelId) => ({
      id: `cand-${modelId}`,
          label: props.models.find((model) => model.id === modelId)?.name ?? modelId,
      modelId,
      modelName: props.models.find((model) => model.id === modelId)?.name ?? modelId,
      sampling: { temperature },
      load: null,
    }));
    props.onCreate({
      label: label.trim() || t('llm.写作基准'),
      prompts,
      candidates,
      seeds: randomSeeds(seedCount, Math.random),
      maxTokens,
    });
  };

  return (
    <FormStack>
      <Field>
        <span>{t('llm.运行名称')}</span>
        <Input value={label} onChange={(event) => setLabel(event.target.value)} />
      </Field>
      <Field>
        <span>{t('llm.提示词（内置场景 + 自定义）')}</span>
        <Select
          mode="multiple"
          value={promptIds}
          options={promptOptions}
          onChange={(value: string[]) => setPromptIds(value)}
        />
      </Field>
      <Field>
        <span>{t('llm.添加自定义提示词（持久化保存）')}</span>
        <Input
          placeholder={t('llm.提示词名称')}
          value={newPromptTitle}
          onChange={(e) => setNewPromptTitle(e.target.value)}
        />
        <Input.TextArea
          rows={3}
          placeholder={t('llm.场景说明与写作要求（模型将按此提示写作）')}
          value={newPromptText}
          onChange={(e) => setNewPromptText(e.target.value)}
        />
        <div>
          <Button
            size="small"
            loading={savingPrompt}
            disabled={savingPrompt || !newPromptTitle.trim() || !newPromptText.trim()}
            onClick={() => void addCustomPrompt()}
          >
            {t('llm.保存并选用这条提示词')}
          </Button>
        </div>
      </Field>
      {customPrompts.length > 0 ? (
        <Hint>
          {customPrompts.map((p) => (
            <div key={p.id}>
              {p.title}
              <Button
                type="link"
                size="small"
                loading={savingPrompt}
                onClick={() => {
                  setSavingPrompt(true);
                  localLlmApi.wbenchSavePrompts(customPrompts.filter((x) => x.id !== p.id))
                    .then((saved) => {
                      setCustomPrompts(saved);
                      setPromptIds((prev) => prev.filter((id) => id !== p.id));
                    })
                    .catch(() => undefined)
                    .finally(() => setSavingPrompt(false));
                }}
              >
                {t('llm.删除')}
              </Button>
            </div>
          ))}
        </Hint>
      ) : null}
      <Field>
        <span>{t('llm.候选模型（每个模型一个候选）')}</span>
        <Select
          mode="multiple"
          value={candidateModelIds}
          options={props.models.map((model) => ({ value: model.id, label: model.name }))}
          onChange={(value: string[]) => setCandidateModelIds(value)}
        />
      </Field>
      <Row>
        <Field>
          <span>{t('llm.温度')}</span>
          <InputNumber min={0} max={2} step={0.1} value={temperature} onChange={(value) => setTemperature(typeof value === 'number' ? value : 0.8)} />
        </Field>
        <Field>
          <span>{t('llm.种子数')}</span>
          <InputNumber min={1} max={5} value={seedCount} onChange={(value) => setSeedCount(typeof value === 'number' ? value : 1)} />
        </Field>
        <Field>
          <span>{t('llm.最大 token')}</span>
          <InputNumber min={32} max={8192} value={maxTokens} onChange={(value) => setMaxTokens(typeof value === 'number' ? value : 600)} />
        </Field>
      </Row>
      <Hint>
        {t('llm.输出数 = 提示词 × 候选 × 种子。运行后为同提示词、同种子的不同候选自动配对，由你投票（或让评审模型裁决）。')}
      </Hint>
      <Button
        type="primary"
        loading={props.busy}
        disabled={props.busy || promptIds.length === 0 || candidateModelIds.length === 0}
        onClick={submit}
      >
        {t('llm.创建并开始')}
      </Button>
    </FormStack>
  );
}
