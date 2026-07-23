/**
 * 渠道配置表单组件
 * 根据渠道类型动态渲染不同的配置字段
 */
import { useMemo } from 'react';
import { Form, Input, Select, Switch } from 'antd';
import type { ChannelFormField } from './channelTypes';
import { getChannelMeta, parseIdList, formatIdList } from './channelTypes';
import { FormContainer } from './styles';

const { TextArea } = Input;

/* 配置表单值 */
export interface ChannelFormValues {
  name?: string;
  enabled: boolean;
  bot_token?: string;
  app_id?: string;
  app_secret?: string;
  client_secret?: string;
  app_token?: string;
  token_path?: string;
  encrypt_key?: string;
  verification_token?: string;
  domain?: 'feishu' | 'lark';
  allowed_chat_ids?: string;
  allowed_channel_ids?: string;
  custom?: Record<string, string>;
}

/* 渠道配置弹出表单字段属性 */
interface ChannelFormFieldsProps {
  channelType: string;
}

/**
 * 渠道配置表单字段
 * 根据渠道类型动态渲染对应的配置字段
 */
export function ChannelFormFields({ channelType }: ChannelFormFieldsProps) {
  const meta = getChannelMeta(channelType);
  const fields = meta?.fields || [];

  return (
    <FormContainer>
      <Form.Item
        name="name"
        label="渠道名称"
      >
        <Input placeholder="可选，留空自动生成" />
      </Form.Item>

      {fields.map((field) => (
        <FormField key={field.name} field={field} />
      ))}

      <Form.Item
        name="enabled"
        label="启用"
        valuePropName="checked"
      >
        <Switch />
      </Form.Item>
    </FormContainer>
  );
}

/* 单个表单字段 */
function FormField({ field }: { field: ChannelFormField }) {
  const { name, label, type, required, placeholder, options } = field;

  const rules = useMemo(() => {
    const rulesList: Record<string, unknown>[] = [];
    if (required) {
      rulesList.push({ required: true, message: `${label}不能为空` });
    }
    return rulesList;
  }, [label, required]);

  /* 文本域类型字段，需要特殊处理 value 转换 */
  const isIdList = name === 'allowed_chat_ids' || name === 'allowed_channel_ids';

  let inputNode: React.ReactNode;

  switch (type) {
    case 'password':
      inputNode = <Input.Password placeholder={placeholder} />;
      break;
    case 'select':
      inputNode = (
        <Select placeholder={placeholder}>
          {options?.map((opt) => (
            <Select.Option key={opt.value} value={opt.value}>
              {opt.label}
            </Select.Option>
          ))}
        </Select>
      );
      break;
    case 'textarea':
      inputNode = <TextArea rows={3} placeholder={placeholder} />;
      break;
    default:
      inputNode = <Input placeholder={placeholder} />;
  }

  return (
    <Form.Item
      name={name}
      label={label}
      rules={rules}
      getValueFromEvent={isIdList ? (e: React.ChangeEvent<HTMLTextAreaElement>) => e.target.value : undefined}
    >
      {inputNode}
    </Form.Item>
  );
}

/**
 * 将表单值转换为 API 参数
 * 处理文本数组字段的转换
 */
export function transformFormToParams(
  channelType: string,
  values: ChannelFormValues,
): Record<string, unknown> {
  const params: Record<string, unknown> = {
    channelType,
    ...values,
  };

  /* 文本数组字段转 JSON 数组 */
  if (values.allowed_chat_ids) {
    params.allowed_chat_ids = parseIdList(values.allowed_chat_ids);
  }
  if (values.allowed_channel_ids) {
    params.allowed_channel_ids = parseIdList(values.allowed_channel_ids);
  }

  return params;
}

/**
 * 将 API 返回的表单值转换为表单值
 * 处理 JSON 数组字段转文本
 */
export function transformFormFromApi(
  values: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...values };

  /* JSON 数组字段转文本 */
  if (Array.isArray(values.allowed_chat_ids)) {
    result.allowed_chat_ids = formatIdList(values.allowed_chat_ids as string[]);
  }
  if (Array.isArray(values.allowed_channel_ids)) {
    result.allowed_channel_ids = formatIdList(values.allowed_channel_ids as string[]);
  }

  return result;
}