// info 本地模型网关供应商分组表单：Form.List、校验与添加/移除

import { Button, Divider, Form } from 'antd';
import type { FormInstance } from 'antd';
import { PlusOutlined } from '@ant-design/icons';

import type { LocalModelGatewayMode } from '../../../../../../../../../../shared/ide/localModelGateway';
import { useI18n } from '../../../../i18n';
import type { ProviderAccount } from '../../../../types/codeCli';
import { resolveGatewayAccountModels } from './localModelGatewayAccountModels';
import type {
  LocalModelGatewayFormValues,
  LocalModelGatewayProviderFormValue,
} from './localModelGatewayFormTypes';
import { LocalModelGatewayProviderFields } from './LocalModelGatewayProviderFields';

// info 供应商分组表单入参
export interface LocalModelGatewayProvidersFormListProps {
  // info 表单实例
  form: FormInstance<LocalModelGatewayFormValues>;
  // info 可选供应商账户
  accounts: ProviderAccount[];
  // info 当前模式
  mode: LocalModelGatewayMode;
  // info 当前供应商分组
  providerForms: LocalModelGatewayProviderFormValue[];
  // info 已被占用的供应商 id
  selectedProviderIds: Set<string>;
}

// info 生成新增供应商草稿（跳过已占用账户）
function createProviderDraft(
  existing: LocalModelGatewayProviderFormValue[],
  accounts: ProviderAccount[],
): LocalModelGatewayProviderFormValue {
  const used = new Set(existing.map((item) => item.providerId).filter(Boolean));
  const account = accounts.find((item) => !used.has(item.id));
  const models = resolveGatewayAccountModels(account);
  return {
    providerId: account?.id,
    priority: existing.length + 1,
    modelBindings: models[0] ? [{ modelId: models[0] }] : [],
  };
}

// info 本地模型网关供应商分组表单
export function LocalModelGatewayProvidersFormList(
  props: LocalModelGatewayProvidersFormListProps,
) {
  const { form, accounts, mode, providerForms, selectedProviderIds } = props;
  const { t } = useI18n();

  return (
    <>
      <Divider plain>{t('settings.localModelGateway.providersTitle')}</Divider>
      <Form.List
        name="providers"
        rules={[
          {
            validator: async (_, value) => {
              const list = (value ?? []) as LocalModelGatewayProviderFormValue[];
              if (list.length === 0) {
                throw new Error(t('settings.localModelGateway.providersRequired'));
              }
              for (const item of list) {
                if (!item?.providerId) {
                  throw new Error(t('settings.localModelGateway.providerRequired'));
                }
                if (!item.modelBindings || item.modelBindings.length === 0) {
                  throw new Error(t('settings.localModelGateway.modelsRequired'));
                }
              }
            },
          },
        ]}
      >
        {(fields, { add, remove }) => (
          <>
            {fields.map((field) => (
              <LocalModelGatewayProviderFields
                key={field.key}
                field={field}
                form={form}
                accounts={accounts}
                selectedProviderIds={selectedProviderIds}
                canRemove={fields.length > 1}
                showPriority={mode === 'multi'}
                onRemove={remove}
              />
            ))}
            {mode === 'multi' ? (
              <Button
                type="dashed"
                block
                icon={<PlusOutlined />}
                title={t('settings.localModelGateway.addProvider')}
                aria-label={t('settings.localModelGateway.addProvider')}
                disabled={selectedProviderIds.size >= accounts.length}
                onClick={() => add(createProviderDraft(providerForms, accounts))}
              />
            ) : null}
          </>
        )}
      </Form.List>
    </>
  );
}
