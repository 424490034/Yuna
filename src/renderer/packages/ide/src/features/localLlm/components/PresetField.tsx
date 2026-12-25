/**
 * 加载预设的可复用字段控件与字段布局。
 */
import { useMemo } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { InputNumber, Select } from 'antd';
import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 字段网格
export const FieldGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 12px;

  && .ant-select,
  && .ant-input-number,
  && .ant-input {
    width: 100%;
  }
`;

// 单个字段块
export const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

// 字段标签
export const FieldLabel = styled.span`
  font-size: var(--void-font-size-xs);
  line-height: 1.4;
  color: ${theme.textSecondary};
`;

// 字段标签行（标签 + 可选操作）
const FieldLabelRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 24px;
`;

// 字段提示
export const FieldHint = styled.span`
  font-size: var(--void-font-size-xs);
  line-height: 1.4;
  color: ${theme.textMuted};
`;

// 布尔开关选项
const BOOLEAN_OPTIONS: Array<{ value: string; labelKey: string }> = [
  { value: '', labelKey: 'llm.引擎默认' },
  { value: 'true', labelKey: 'llm.开启' },
  { value: 'false', labelKey: 'llm.关闭' },
];

// 数值字段属性
interface NumberFieldProps {
  // 标签
  label: string;
  // 当前值
  value: number | null;
  // 最小值
  min?: number;
  // 最大值
  max?: number;
  // 步进
  step?: number;
  // 小数位
  precision?: number;
  // 提示
  hint?: string;
  // 变更回调
  onChange: (value: number | null) => void;
  // 可选标签行操作
  action?: ReactNode;
}

// 数值输入字段
export function NumberField(props: NumberFieldProps): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  return (
    <Field>
      {props.action ? (
        <FieldLabelRow>
          <FieldLabel>{props.label}</FieldLabel>
          {props.action}
        </FieldLabelRow>
      ) : (
        <FieldLabel>{props.label}</FieldLabel>
      )}
      <InputNumber<number>
        value={props.value}
        min={props.min}
        max={props.max}
        step={props.step}
        precision={props.precision}
        placeholder={t('llm.引擎默认')}
        aria-label={props.label}
        controls
        onChange={(value) => props.onChange(value)}
      />
      {props.hint ? <FieldHint>{props.hint}</FieldHint> : null}
    </Field>
  );
}

// 下拉字段属性
interface SelectFieldProps<T extends string | number> {
  // 标签
  label: string;
  // 当前值
  value: T | undefined;
  // 选项
  options: Array<{ value: T; label: string }>;
  // 变更回调
  onChange: (value: T | undefined) => void;
}

// 可清空的下拉字段
export function SelectField<T extends string | number>(
  props: SelectFieldProps<T>,
): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  return (
    <Field>
      <FieldLabel>{props.label}</FieldLabel>
      <Select<T>
        allowClear
        value={props.value}
        options={props.options}
        placeholder={t('llm.引擎默认')}
        aria-label={props.label}
        onChange={(value) => props.onChange(value)}
      />
    </Field>
  );
}

// 布尔开关字段属性
interface BooleanFieldProps {
  // 标签
  label: string;
  // 当前值
  value: boolean | undefined;
  // 变更回调
  onChange: (value: boolean | undefined) => void;
}

// 三态布尔开关字段，空值表示使用引擎默认
export function BooleanField(props: BooleanFieldProps): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 当前语言下的布尔开关选项
  const booleanOptions = useMemo(
    () => BOOLEAN_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) })),
    [t],
  );
  // 把布尔值转换为下拉字符串值
  const current = props.value === undefined ? '' : props.value ? 'true' : 'false';
  return (
    <Field>
      <FieldLabel>{props.label}</FieldLabel>
      <Select<string>
        value={current}
        options={booleanOptions}
        aria-label={props.label}
        onChange={(next) =>
          props.onChange(next === '' ? undefined : next === 'true')
        }
      />
    </Field>
  );
}
