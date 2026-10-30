// info 内置工具配置编辑抽屉（antd Drawer + Form，提交 loading 态）
import { useCallback, useMemo } from 'react';
import { Button, Drawer, Form, Input, InputNumber, Switch } from 'antd';
import styled from 'styled-components';
import { useI18n } from '../../../i18n';
import type { BuiltinConfigField } from './builtinTools.types';

// info 保存按钮（顶部留白与表单分隔）
const SaveButton = styled(Button)`
  margin-top: 8px;
`;

// info 数字输入（整行宽度）
const FullWidthNumber = styled(InputNumber)`
  width: 100%;
`;

// info 表单值形态（key → 可序列化值）
type FormValues = Record<string, unknown>;

// info 抽屉入参
export interface BuiltinToolEditDrawerProps {
  // info 是否可见
  open: boolean;
  // info 抽屉标题
  title: string;
  // info 待编辑字段
  fields: BuiltinConfigField[];
  // info 当前值快照（打开时初始化表单）
  values: FormValues;
  // info 提交中（loading 态）
  saving: boolean;
  // info 弹窗挂载容器（当前窗口浮层根，为空时内联渲染在调用方组件树内）
  containerEl: HTMLElement | null;
  // info 提交回调（表单值）
  onSubmit: (values: FormValues) => void;
  // info 关闭回调
  onClose: () => void;
}

/**
 * 内置工具配置编辑抽屉
 */
export function BuiltinToolEditDrawer(props: BuiltinToolEditDrawerProps) {
  const { open, title, fields, values, saving, containerEl, onSubmit, onClose } = props;
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 表单实例
  const [form] = Form.useForm<FormValues>();

  // info 初始值（key → 当前值，供表单初始化）
  const initialValues = useMemo<FormValues>(() => {
    const result: FormValues = {};
    for (const field of fields) {
      result[field.key] = values[field.key];
    }
    return result;
  }, [fields, values]);

  // info 提交处理（Form onFinish）
  const handleFinish = useCallback(
    (next: FormValues) => {
      onSubmit(next);
    },
    [onSubmit],
  );

  // info 渲染单个字段控件
  const renderField = useCallback(
    (field: BuiltinConfigField) => {
      // info 字段标签（动态覆盖优先）
      const label = field.labelOverride ?? t(field.labelKey);
      // info 布尔开关
      if (field.kind === 'switch') {
        return (
          <Form.Item key={field.key} name={field.key} label={label} valuePropName="checked">
            <Switch />
          </Form.Item>
        );
      }
      // info 数字输入
      if (field.kind === 'number') {
        return (
          <Form.Item key={field.key} name={field.key} label={label}>
            <FullWidthNumber />
          </Form.Item>
        );
      }
      // info 列表输入（每行一个路径）
      if (field.kind === 'list') {
        return (
          <Form.Item key={field.key} name={field.key} label={label} tooltip={t('settings.builtinTools.field.listTooltip')}>
            <Input.TextArea rows={4} placeholder={'C:\\a\nC:\\b'} />
          </Form.Item>
        );
      }
      // info 文本输入（敏感值仍明文编辑，展示层脱敏）
      return (
        <Form.Item key={field.key} name={field.key} label={label}>
          <Input autoComplete="off" />
        </Form.Item>
      );
    },
    [t],
  );

  return (
    <Drawer
      open={open}
      title={title}
      destroyOnHidden
      onClose={onClose}
      // info 抽屉挂载到当前窗口设置浮层根，避免祖先 transform 限制 fixed 层级
      getContainer={containerEl ?? false}
    >
      <Form form={form} layout="vertical" initialValues={initialValues} onFinish={handleFinish}>
        {fields.map(renderField)}
        {/* info 保存按钮：请求期间强制 loading，防重复提交 */}
        <SaveButton type="primary" htmlType="submit" loading={saving}>
          {saving ? t('settings.builtinTools.saving') : t('common.save')}
        </SaveButton>
      </Form>
    </Drawer>
  );
}
