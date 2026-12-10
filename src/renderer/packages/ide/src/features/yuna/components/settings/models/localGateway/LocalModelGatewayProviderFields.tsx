// info 本地模型网关供应商绑定编辑行：供应商、优先级、模型多选（含提供商标识）与移除

import { Button, Form, InputNumber, Select, Switch } from 'antd';
import type { FormInstance, FormListFieldData } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';

import {
  LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITY_LABEL_KEYS,
  LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITIES,
} from '../../../../../../../../../../shared/ide/localModelGateway';
import { useI18n } from '../../../../i18n';
import type { ProviderAccount } from '../../../../types/codeCli';
import { resolveGatewayAccountModels } from './localModelGatewayAccountModels';
import type {
  LocalModelGatewayFormValues,
  LocalModelGatewayModelFormValue,
} from './localModelGatewayFormTypes';

// info 供应商行模型绑定草稿类型（来自表单值定义，数组元素字段均可选）
type ProviderFormValue = LocalModelGatewayFormValues['providers'][number];
type ModelBindingDraft = NonNullable<ProviderFormValue['modelBindings']>[number];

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
        // info 以已有绑定为基础同步勾选集（保留身份配置），新增项补默认绑定
        const next = modelIds.map((modelId) => {
          const existing = value.find((binding) => binding?.modelId === modelId);
          return existing ?? { modelId, providerIdentity: 'default' as const };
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
  // info 当前行模型绑定列表（含身份）
  const modelBindings = Form.useWatch(
    ['providers', field.name, 'modelBindings'],
    form,
  ) as ModelBindingDraft[] | undefined;
  // info 按下标读取绑定行身份（开关显隐判定；Form.useWatch 整表已在 modelBindings 内）
  const watchedIdentity = (index: number) => modelBindings?.[index]?.providerIdentity;
  // info 提供商标识选项（default/预置配方）
  const identityOptions = LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITIES.map(
    (identity) => ({
      label: t(LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITY_LABEL_KEYS[identity]),
      value: identity,
    }),
  );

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

      {/* info 模型绑定挂注册字段（Form.Item name）：value 为绑定数组，勾选变化经受控组件写回并保留身份配置 */}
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

      {/* info 已选模型的提供商标识（身份配方注入上游头；default 不注入） */}
      {(modelBindings ?? []).length > 0 ? (
        <div className="ref-local-gateway-model-identities">
          {(modelBindings ?? []).map((binding, index) => (
            <div
              key={binding?.modelId ?? index}
              className="ref-local-gateway-model-identity-row"
            >
              <span className="ref-local-gateway-model-identity-model">
                {binding?.modelId}
              </span>
              <Form.Item
                name={[field.name, 'modelBindings', index, 'providerIdentity']}
                initialValue="default"
                noStyle
              >
                <Select size="small" options={identityOptions} />
              </Form.Item>
              {/* info 会话头默认填充开关：仅 opencode-go 显示（上游强制会话头，关闭后无头请求原样透传） */}
              {watchedIdentity(index) === 'opencode-go' ? (
                <Form.Item
                  name={[field.name, 'modelBindings', index, 'identityFillSession']}
                  valuePropName="checked"
                  initialValue={true}
                  noStyle
                >
                  <Switch
                    size="small"
                    title={t('settings.localModelGateway.identityFillSessionHint')}
                  />
                </Form.Item>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
