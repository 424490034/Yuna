// info 本地模型网关供应商绑定编辑行：供应商、优先级、模型多选与移除

import { Button, Form, InputNumber, Select } from 'antd';
import type { FormInstance, FormListFieldData } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';

import { useI18n } from '../../../../i18n';
import type { ProviderAccount } from '../../../../types/codeCli';
import { resolveGatewayAccountModels } from './localModelGatewayAccountModels';
import type { LocalModelGatewayFormValues } from './localModelGatewayFormTypes';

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
      ['providers', field.name, 'modelIds'],
      nextModels[0] ? [nextModels[0]] : [],
    );
  };

  return (
    <div className="ref-local-gateway-provider-editor">
      <Form.Item
        name={[field.name, 'providerId']}
        label={t('settings.localModelGateway.providerLabel')}
        rules={[
          {
            required: true,
            message: t('settings.localModelGateway.providerRequired'),
          },
        ]}
      >
        <Select
          showSearch
          optionFilterProp="label"
          options={providerOptions}
          placeholder={t('settings.localModelGateway.providerPlaceholder')}
          onChange={handleProviderChange}
        />
      </Form.Item>

      {/* info 优先级与移除仅多供应商模式展示：单供应商无可排序/可移除对象 */}
      {showPriority ? (
        <div className="ref-local-gateway-provider-editor-row">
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
          <Button
            type="text"
            danger
            icon={<DeleteOutlined />}
            title={t('settings.localModelGateway.removeProvider')}
            aria-label={t('settings.localModelGateway.removeProvider')}
            disabled={!canRemove}
            onClick={() => onRemove(field.name)}
          />
        </div>
      ) : null}

      <Form.Item
        name={[field.name, 'modelIds']}
        label={t('settings.localModelGateway.modelsLabel')}
        rules={[
          {
            required: true,
            message: t('settings.localModelGateway.modelsRequired'),
          },
        ]}
      >
        <Select
          mode="tags"
          tokenSeparators={[',']}
          options={modelOptions}
          placeholder={t('settings.localModelGateway.modelsPlaceholder')}
        />
      </Form.Item>
    </div>
  );
}
