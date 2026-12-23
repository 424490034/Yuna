// info 本地模型网关供应商绑定编辑行：底层供应商（含移除）、优先级与模型多选
// info 提供商标识为网关级全局配置（见 EditDrawer），不再 per-model 设置

import { Button, Form, InputNumber, Select } from 'antd';
import type { FormInstance, FormListFieldData } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';

import { useI18n } from '../../../../i18n';
import type { ProviderAccount } from '../../../../types/codeCli';
import { resolveGatewayAccountModels } from './localModelGatewayAccountModels';
import type {
  LocalModelGatewayFormValues,
  LocalModelGatewayModelFormValue,
} from './localModelGatewayFormTypes';

// info 模型绑定受控组件：Form.Item 注册 modelBindings 字段（value=绑定数组），内部映射为 tags 多选
// info 注意必须注册字段：未注册路径在 Form.useWatch/getFieldsValue 里会被过滤，导致回填与联动全部失效
function ModelBindingsControl(props: {
  value?: LocalModelGatewayModelFormValue[];
  onChange?: (next: LocalModelGatewayModelFormValue[]) => void;
  modelOptions: { label: string; value: string }[];
  placeholder: string;
}) {
  const { value = [], onChange, modelOptions, placeholder } = props;
  return (
    <Select
      mode="tags"
      tokenSeparators={[',']}
      value={value.map((binding) => binding?.modelId ?? '')}
      options={modelOptions}
      placeholder={placeholder}
      onChange={(modelIds: string[]) => {
        // info 以已有绑定为基础同步勾选集（保留已有绑定对象），新增项补默认绑定
        const next = modelIds.map((modelId) => {
          const existing = value.find((binding) => binding?.modelId === modelId);
          return existing ?? { modelId };
        });
        onChange?.(next);
      }}
    />
  );
}

// info 供应商编辑行入参
export interface LocalModelGatewayProviderFieldsProps {
  // info Form.List 行数据
  field: FormListFieldData;
  // info 表单实例
  form: FormInstance<LocalModelGatewayFormValues>;
  // info 可选供应商账户
  accounts: ProviderAccount[];
  // info 已被其他行占用的供应商 id
  selectedProviderIds: Set<string>;
  // info 是否允许移除本行
  canRemove: boolean;
  // info 是否展示优先级（仅多供应商模式有意义）
  showPriority: boolean;
  // info 移除本行
  onRemove: (index: number) => void;
}

// info 本地模型网关供应商绑定编辑行
export function LocalModelGatewayProviderFields(
  props: LocalModelGatewayProviderFieldsProps,
) {
  const { field, form, accounts, selectedProviderIds, canRemove, showPriority, onRemove } =
    props;
  const { t } = useI18n();
  // info 当前行选中的供应商 id
  const providerId = Form.useWatch(
    ['providers', field.name, 'providerId'],
    form,
  ) as string | undefined;
  // info 当前供应商账户
  const account = accounts.find((item) => item.id === providerId);
  // info 可选模型
  const models = resolveGatewayAccountModels(account);
  // info 供应商选项（排除其他行已选）
  const providerOptions = accounts
    .filter((item) => item.id === providerId || !selectedProviderIds.has(item.id))
    .map((item) => ({ label: item.label, value: item.id }));
  // info 模型选项
  const modelOptions = models.map((model) => ({ label: model, value: model }));

  // info 切换供应商时重置该行模型
  const handleProviderChange = (value: string) => {
    const nextModels = resolveGatewayAccountModels(
      accounts.find((item) => item.id === value),
    );
    form.setFieldValue(
      ['providers', field.name, 'modelBindings'],
      nextModels[0] ? [{ modelId: nextModels[0] }] : [],
    );
  };

  return (
    <div className="ref-local-gateway-provider-editor">
      {/* info 底层供应商 + 移除按钮同行：按钮固定右侧不占独立行 */}
      <div className="ref-local-gateway-provider-editor-row">
        <Form.Item
          name={[field.name, 'providerId']}
          label={t('settings.localModelGateway.providerLabel')}
          rules={[
            {
              required: true,
              message: t('settings.localModelGateway.providerRequired'),
            },
          ]}
          className="ref-local-gateway-provider-editor-main"
        >
          <Select
            showSearch
            optionFilterProp="label"
            options={providerOptions}
            placeholder={t('settings.localModelGateway.providerPlaceholder')}
            onChange={handleProviderChange}
          />
        </Form.Item>
        <Button
          type="text"
          danger
          icon={<DeleteOutlined />}
          title={t('settings.localModelGateway.removeProvider')}
          aria-label={t('settings.localModelGateway.removeProvider')}
          disabled={!canRemove}
          className="ref-local-gateway-provider-remove"
          onClick={() => onRemove(field.name)}
        />
      </div>

      {/* info 优先级仅多供应商模式展示：单供应商无可排序对象 */}
      {showPriority ? (
        <Form.Item
          name={[field.name, 'priority']}
          label={t('settings.localModelGateway.priorityLabel')}
          rules={[
            {
              required: true,
              message: t('settings.localModelGateway.priorityRequired'),
            },
          ]}
        >
          <InputNumber min={1} max={99} precision={0} />
        </Form.Item>
      ) : null}

      {/* info 模型绑定挂注册字段（Form.Item name）：value 为绑定数组，勾选变化经受控组件写回 */}
      <Form.Item
        name={[field.name, 'modelBindings']}
        label={t('settings.localModelGateway.modelsLabel')}
        required
        rules={[
          {
            validator: async (_, value: LocalModelGatewayModelFormValue[] | undefined) => {
              if (!value || value.length === 0) {
                throw new Error(t('settings.localModelGateway.modelsRequired'));
              }
            },
          },
        ]}
      >
        <ModelBindingsControl
          modelOptions={modelOptions}
          placeholder={t('settings.localModelGateway.modelsPlaceholder')}
        />
      </Form.Item>
    </div>
  );
}
