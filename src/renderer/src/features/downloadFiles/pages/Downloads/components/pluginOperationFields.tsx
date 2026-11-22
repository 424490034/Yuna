import { t } from '../../../i18n';
import React from 'react';
import type { Rule } from 'antd/es/form';
import {
  DownloaderInput,
  DownloaderSelect,
  DownloaderSwitch,
} from '../../../components/ui/Form';
import type { DownloadPluginOperationParamSchema } from '../../../../../../../main/utils/downloadPlugins/types';

/** 布尔字段开关属性 */
interface OperationSwitchProps {
  /** 当前值 */
  checked?: boolean;
  /** 值变更 */
  onChange?: (checked: boolean) => void;
  /** 无障碍标签 */
  ariaLabel?: string;
}

/**
 * 布尔字段开关
 * @param props 开关属性
 * @returns 开关元素
 */
const OperationSwitch: React.FC<OperationSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
}: OperationSwitchProps) => (
  <DownloaderSwitch
    checked={Boolean(checked)}
    ariaLabel={ariaLabel ?? ''}
    onChange={(value) => onChange?.(value)}
  />
);

/**
 * 构建字段校验规则
 * @param field 参数字段
 * @param required 是否必填
 * @returns 校验规则
 */
export const buildOperationFieldRules = (
  field: DownloadPluginOperationParamSchema,
  required: boolean,
): Rule[] => {
  const rules: Rule[] = [];
  if (required) {
    rules.push({
      required: true,
      message: t("Field {0} is required", {
        "0": field.title ?? '',
      }),
    });
  }
  return rules;
};

/**
 * 渲染字段控件
 * @param field 参数字段
 * @returns 控件元素
 */
export const renderOperationField = (
  field: DownloadPluginOperationParamSchema,
) => {
  if (field.type === 'boolean') {
    return <OperationSwitch ariaLabel={field.title ?? ''} />;
  }
  if (field.enum && field.enum.length > 0) {
    const options = [
      { label: t("Select value"), value: '' },
      ...field.enum.map((item) => ({
        label: String(item),
        value: JSON.stringify(item),
      })),
    ];
    return <DownloaderSelect options={options} />;
  }
  return (
    <DownloaderInput
      type={
        field.type === 'number' || field.type === 'integer' ? 'number' : 'text'
      }
      min={field.minimum}
      max={field.maximum}
      maxLength={field.maxLength}
      placeholder={field.description ?? field.title}
    />
  );
};
