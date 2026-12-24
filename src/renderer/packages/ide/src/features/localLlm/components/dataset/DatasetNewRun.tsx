/**
 * Dataset 新建运行表单：标题、输入（JSONL / CSV / 纯文本）、模板、系统提示、模型与采样数。
 */
import { useCallback, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Input, InputNumber, Select, Switch } from 'antd';
import styled from 'styled-components';
import type {
  DatasetCreate,
  DatasetInput,
} from '../../../../../../../../shared/localLlm/dataset';
import {
  datasetProblems,
  fillTemplate,
  inputColumns,
  parseInputs,
  templateFields,
} from '../../../../../../../../shared/localLlm/dataset';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';
import { localLlmApi } from '../../apis/localLlmApi';

// 字段：分组面板化（Plinth field 形态）
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-lg);
  background: ${theme.panel};
  color: ${theme.textSecondary};
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-medium);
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
  line-height: 1.6;
`;

// 错误
const ErrorText = styled(Hint)`
  color: ${theme.danger};
`;

// 输入格式选择器宽度
const KindSelect = styled.div`
  width: 260px;
`;

// 预览
const Preview = styled.div`
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-sm);
  background: ${theme.overlay};
  padding: 8px 10px;
  color: ${theme.textPrimary};
  font-size: var(--void-font-size-xs);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 160px;
  overflow-y: auto;
`;

// 模型选项
export interface DatasetModelOption {
  id: string;
  name: string;
}

// 新建运行属性
interface DatasetNewRunProps {
  models: DatasetModelOption[];
  busy: boolean;
  error: string | null;
  onCreate: (req: DatasetCreate) => void;
}

// 输入格式选项
const KIND_OPTIONS = [
  { value: 'lines', label: '纯文本（每行一条 → input）' },
  { value: 'jsonl', label: 'JSONL（每行一个对象）' },
  { value: 'csv', label: 'CSV（首行列名）' },
];

// 新建运行表单
export function DatasetNewRun(props: DatasetNewRunProps): ReactElement {
  // 标题
  const [title, setTitle] = useState('');
  // 输入文本
  const [inputText, setInputText] = useState('');
  // 输入格式
  const [kind, setKind] = useState<'jsonl' | 'csv' | 'lines'>('lines');
  // 模板
  const [template, setTemplate] = useState('');
  // 系统提示
  const [systemPrompt, setSystemPrompt] = useState('');
  // 选中的模型
  const [modelIds, setModelIds] = useState<string[]>([]);
  // 采样数
  const [samples, setSamples] = useState(1);
  // 温度
  const [temperature, setTemperature] = useState(0.8);
  // 最大 token
  const [maxTokens, setMaxTokens] = useState(1024);
  // 是否关闭思考型模型的思考输出（写入 run.config.thinkingOff 供推理请求使用）
  const [thinkingOff, setThinkingOff] = useState(true);
  // 导入中
  const [importing, setImporting] = useState(false);
  // 导入错误
  const [importError, setImportError] = useState<string | null>(null);

  // 从文件导入输入文本
  const importFile = useCallback(async () => {
    if (importing) return;
    setImporting(true);
    setImportError(null);
    try {
      const picked = await localLlmApi.pickDatasetInputFile();
      if (!picked) return;
      setInputText(picked.text);
      const lower = picked.file.toLowerCase();
      setKind(lower.endsWith('.jsonl') ? 'jsonl' : lower.endsWith('.csv') ? 'csv' : 'lines');
    } catch {
      setImportError('无法读取这个文件');
    } finally {
      setImporting(false);
    }
  }, [importing]);

  // 解析输入
  const parsed = useMemo((): { inputs: DatasetInput[]; error: string | null } => {
    try {
      return { inputs: parseInputs(inputText, kind), error: null };
    } catch (error) {
      return { inputs: [], error: error instanceof Error ? error.message : String(error) };
    }
  }, [inputText, kind]);

  // 列名
  const columns = useMemo(() => inputColumns(parsed.inputs), [parsed.inputs]);
  // 模板字段
  const fields = useMemo(() => templateFields(template), [template]);
  // 首个输入的模板填充预览
  const preview = useMemo(() => {
    if (!parsed.inputs[0] || !template.trim()) return '';
    return fillTemplate(template, parsed.inputs[0]);
  }, [parsed.inputs, template]);

  // 组装请求并检查问题
  const req: DatasetCreate = {
    title,
    config: {
      template,
      systemPrompt,
      models: modelIds.map((modelId) => ({ modelId, temperature, topP: null, maxTokens })),
      samples,
        thinkingOff,
    },
    inputs: parsed.inputs,
  };
  const problems = datasetProblems(req);
  const blocked = props.busy || problems.length > 0 || parsed.error !== null;

  return (
    <div>
      <Field>
        <span>运行名称</span>
        <Input value={title} placeholder="例如：摘要生成" onChange={(event) => setTitle(event.target.value)} />
      </Field>
      <Field>
        <span>输入</span>
        <KindSelect>
          <Select
            value={kind}
            options={KIND_OPTIONS}
            onChange={(value: 'jsonl' | 'csv' | 'lines') => setKind(value)}
          />
        </KindSelect>
        <Button loading={importing} disabled={importing} onClick={() => void importFile()}>
          从文件导入
        </Button>
        {importError ? <ErrorText>{importError}</ErrorText> : null}
        <Input.TextArea
          rows={4}
          value={inputText}
          placeholder={kind === 'lines' ? '每行一条输入' : kind === 'csv' ? 'name,text\nA,hello' : '{"name":"A","text":"hello"}'}
          onChange={(event) => setInputText(event.target.value)}
        />
      </Field>
      {parsed.error ? <ErrorText>{parsed.error}</ErrorText> : null}
      <Hint>
        已解析 {parsed.inputs.length} 条输入{columns.length > 0 ? `，列：${columns.join(', ')}` : ''}
      </Hint>
      <Field>
        <span>提示词模板（用 {'{{列名}}'} 引用输入，例如 {'{{input}}'}）</span>
        <Input.TextArea
          rows={4}
          value={template}
          placeholder="把下面的内容翻译成英文：{{input}}"
          onChange={(event) => setTemplate(event.target.value)}
        />
      </Field>
      {fields.length > 0 ? <Hint>模板字段：{fields.join(', ')}</Hint> : null}
      {preview ? (
        <>
          <Hint>首条提示词预览</Hint>
          <Preview>{preview}</Preview>
        </>
      ) : null}
      <Field>
        <span>系统提示（可选）</span>
        <Input.TextArea
          rows={2}
          value={systemPrompt}
          onChange={(event) => setSystemPrompt(event.target.value)}
        />
      </Field>
      <Field>
        <span>模型（可多选）</span>
        <Select
          mode="multiple"
          value={modelIds}
          placeholder="选择模型"
          options={props.models.map((model) => ({ value: model.id, label: model.name }))}
          onChange={(value: string[]) => setModelIds(value)}
        />
      </Field>
      <Row>
        <Field>
          <span>每个模型 × 输入的采样数</span>
          <InputNumber min={1} max={4} value={samples} onChange={(value) => setSamples(typeof value === 'number' ? value : 1)} />
        </Field>
        <Field>
          <span>温度</span>
          <InputNumber min={0} max={2} step={0.1} value={temperature} onChange={(value) => setTemperature(typeof value === 'number' ? value : 0.8)} />
        </Field>
        <Field>
          <span>最大 token</span>
          <InputNumber min={16} max={32768} value={maxTokens} onChange={(value) => setMaxTokens(typeof value === 'number' ? value : 1024)} />
        </Field>
        <Field>
          <span>关闭思考输出</span>
          <Switch checked={thinkingOff} onChange={setThinkingOff} />
        </Field>
      </Row>
      {problems.length > 0 ? (
        <Hint>
          {problems.map((problem) => (
            <div key={problem}>{problem}</div>
          ))}
        </Hint>
      ) : null}
      {props.error ? <ErrorText>{props.error}</ErrorText> : null}
      <Button type="primary" loading={props.busy} disabled={blocked} onClick={() => props.onCreate(req)}>
        创建并开始
      </Button>
    </div>
  );
}
