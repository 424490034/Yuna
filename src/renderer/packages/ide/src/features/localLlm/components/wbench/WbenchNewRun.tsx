/**
 * 写作基准新建运行表单：标签、提示词、候选（模型 + 温度）、种子数、最大 token。
 */
import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select } from 'antd';
import styled from 'styled-components';
import type {
  BenchCandidate,
  BenchPrompt,
} from '../../../../../../../../shared/localLlm/writingBench';
import { BUILTIN_PROMPTS, randomSeeds } from '../../../../../../../../shared/localLlm/writingBench';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 10px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 行
const Row = styled.div`
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 10px;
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

  // 提示词选项
  const promptOptions = useMemo(
    () => BUILTIN_PROMPTS.map((prompt) => ({ value: prompt.id, label: prompt.title })),
    [],
  );

  // 提交
  const submit = (): void => {
    const prompts = BUILTIN_PROMPTS.filter((prompt) => promptIds.includes(prompt.id));
    const candidates: BenchCandidate[] = candidateModelIds.map((modelId) => ({
      id: `cand-${modelId}`,
      label: props.models.find((model) => model.id === modelId)?.name ?? modelId,
      modelId,
      modelName: props.models.find((model) => model.id === modelId)?.name ?? modelId,
      sampling: { temperature },
      load: null,
    }));
    props.onCreate({
      label: label.trim() || '写作基准',
      prompts,
      candidates,
      seeds: randomSeeds(seedCount, Math.random),
      maxTokens,
    });
  };

  return (
    <div>
      <Field>
        <span>运行名称</span>
        <Input value={label} onChange={(event) => setLabel(event.target.value)} />
      </Field>
      <Field>
        <span>提示词（内置场景）</span>
        <Select
          mode="multiple"
          value={promptIds}
          options={promptOptions}
          onChange={(value: string[]) => setPromptIds(value)}
        />
      </Field>
      <Field>
        <span>候选模型（每个模型一个候选）</span>
        <Select
          mode="multiple"
          value={candidateModelIds}
          options={props.models.map((model) => ({ value: model.id, label: model.name }))}
          onChange={(value: string[]) => setCandidateModelIds(value)}
        />
      </Field>
      <Row>
        <Field>
          <span>温度</span>
          <InputNumber min={0} max={2} step={0.1} value={temperature} onChange={(value) => setTemperature(typeof value === 'number' ? value : 0.8)} />
        </Field>
        <Field>
          <span>种子数</span>
          <InputNumber min={1} max={5} value={seedCount} onChange={(value) => setSeedCount(typeof value === 'number' ? value : 1)} />
        </Field>
        <Field>
          <span>最大 token</span>
          <InputNumber min={32} max={8192} value={maxTokens} onChange={(value) => setMaxTokens(typeof value === 'number' ? value : 600)} />
        </Field>
      </Row>
      <Hint>
        输出数 = 提示词 × 候选 × 种子。运行后为同提示词、同种子的不同候选自动配对，由你投票（或让评审模型裁决）。
      </Hint>
      <Button
        type="primary"
        loading={props.busy}
        disabled={props.busy || promptIds.length === 0 || candidateModelIds.length === 0}
        onClick={submit}
      >
        创建并开始
      </Button>
    </div>
  );
}
