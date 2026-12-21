/**
 * 按模式采样参数编辑字段：温度、核采样、惩罚与输出长度。
 */
import type { ReactElement } from 'react';
import { InputNumber } from 'antd';
import styled from 'styled-components';
import type { LocalLlmModeSampling } from '../../../../../../../shared/localLlm/contracts';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 采样字段网格
const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px 12px;
`;

// 单个字段
const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 可空采样字段名
export type ModeSamplingKey =
  | 'temperature'
  | 'top_p'
  | 'top_k'
  | 'min_p'
  | 'repeat_penalty'
  | 'presence_penalty'
  | 'frequency_penalty'
  | 'max_tokens'
  | 'seed';

// 字段配置
const FIELDS: Array<{
  key: ModeSamplingKey;
  label: string;
  min: number;
  max: number;
  step: number;
  integer?: boolean;
}> = [
  { key: 'temperature', label: 'temperature', min: 0, max: 2, step: 0.05 },
  { key: 'top_p', label: 'top_p', min: 0, max: 1, step: 0.01 },
  { key: 'top_k', label: 'top_k', min: 0, max: 200, step: 1, integer: true },
  { key: 'min_p', label: 'min_p', min: 0, max: 1, step: 0.01 },
  { key: 'repeat_penalty', label: 'repeat_penalty', min: 0, max: 2, step: 0.05 },
  { key: 'presence_penalty', label: 'presence_penalty', min: -2, max: 2, step: 0.05 },
  { key: 'frequency_penalty', label: 'frequency_penalty', min: -2, max: 2, step: 0.05 },
  { key: 'max_tokens', label: 'max_tokens（0 = 不限）', min: 0, max: 131072, step: 1, integer: true },
  { key: 'seed', label: 'seed', min: 0, max: 2147483647, step: 1, integer: true },
];

// 采样字段属性
interface ModeSamplingFieldsProps {
  // 当前采样值
  value: LocalLlmModeSampling;
  // 更新某个字段
  onChange: (patch: Partial<LocalLlmModeSampling>) => void;
  // 是否禁用
  disabled?: boolean;
}

// 按模式采样字段
export function ModeSamplingFields(props: ModeSamplingFieldsProps): ReactElement {
  return (
    <Grid>
      {FIELDS.map((field) => (
        <Field key={field.key}>
          <span>{field.label}</span>
          <InputNumber
            size="small"
            min={field.min}
            max={field.max}
            step={field.step}
            precision={field.integer ? 0 : undefined}
            value={props.value[field.key] ?? null}
            disabled={props.disabled}
            onChange={(next) =>
              props.onChange({
                [field.key]: typeof next === 'number' ? next : undefined,
              })
            }
          />
        </Field>
      ))}
    </Grid>
  );
}
