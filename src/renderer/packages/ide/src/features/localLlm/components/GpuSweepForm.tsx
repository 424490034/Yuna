/**
 * GPU 层数扫描的候选参数表单。
 */
import type { ReactElement } from 'react';
import { Input, InputNumber, Select } from 'antd';
import { LOCAL_LLM_CPU_MOE_MODES, LOCAL_LLM_KV_CACHE_TYPES } from '../../../../../../../shared/localLlm/contracts';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import { FieldRow, Notice } from './gpuSweepDialogStyled';

// 表单草稿
export interface GpuSweepDraft {
  modelId: string;
  candidatesText: string;
  kvTypesText: string;
  batchSizesText: string;
  moeModesText: string;
  prompt: string;
  maxTokens: number | null;
}

// 表单属性
interface GpuSweepFormProps {
  draft: GpuSweepDraft;
  modelOptions: { value: string; label: string }[];
  disabled: boolean;
  onPatch: (patch: Partial<GpuSweepDraft>) => void;
}

// 候选参数表单
export function GpuSweepForm(props: GpuSweepFormProps): ReactElement {
  const { draft } = props;
  const t = useLocalLlmT();
  return (
    <>
      <FieldRow>
        <span>{t('llm.模型')}</span>
        <Select value={draft.modelId} options={props.modelOptions} disabled={props.disabled} onChange={(value: string) => props.onPatch({ modelId: value })} />
      </FieldRow>
      <FieldRow>
        <span>{t('llm.GPU 层数候选（逗号或空格分隔，最多 8 个）')}</span>
        <Input
          value={draft.candidatesText}
          disabled={props.disabled}
          onChange={(event) => props.onPatch({ candidatesText: event.target.value })}
        />
      </FieldRow>
      <FieldRow>
        <span>{t('llm.KV 缓存类型候选（可选，逗号分隔；留空使用基础预设）')}</span>
        <Input
          value={draft.kvTypesText}
          placeholder={LOCAL_LLM_KV_CACHE_TYPES.join(', ')}
          disabled={props.disabled}
          onChange={(event) => props.onPatch({ kvTypesText: event.target.value })}
        />
      </FieldRow>
      <FieldRow>
        <span>{t('llm.批次大小候选（可选，逗号分隔；留空使用基础预设）')}</span>
        <Input
          value={draft.batchSizesText}
          placeholder={t('llm.例如 512, 1024')}
          disabled={props.disabled}
          onChange={(event) => props.onPatch({ batchSizesText: event.target.value })}
        />
      </FieldRow>
      <FieldRow>
        <span>{t('llm.CPU MoE 模式候选（可选，逗号分隔；留空使用基础预设）')}</span>
        <Input
          value={draft.moeModesText}
          placeholder={LOCAL_LLM_CPU_MOE_MODES.join(', ')}
          disabled={props.disabled}
          onChange={(event) => props.onPatch({ moeModesText: event.target.value })}
        />
      </FieldRow>
      <FieldRow>
        <span>{t('llm.提示词（留空使用默认）')}</span>
        <Input
          value={draft.prompt}
          disabled={props.disabled}
          onChange={(event) => props.onPatch({ prompt: event.target.value })}
        />
      </FieldRow>
      <FieldRow>
        <span>{t('llm.最多生成 token')}</span>
        <InputNumber
          min={1}
          max={512}
          value={draft.maxTokens}
          disabled={props.disabled}
          onChange={(value) => props.onPatch({ maxTokens: typeof value === 'number' ? value : null })}
        />
      </FieldRow>
      <Notice>
        {t('llm.扫描会卸载该模型的已有实例，每档加载后测一次并卸载；请确认没有正在进行的请求。')}
      </Notice>
    </>
  );
}
