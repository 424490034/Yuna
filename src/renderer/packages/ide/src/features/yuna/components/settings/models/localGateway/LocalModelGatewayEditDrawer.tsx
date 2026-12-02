// info 本地模型网关新增/编辑抽屉：供应商 + 模型 + 入站协议 + 局域网开关

import { useEffect, useMemo, useRef } from 'react';
import { Alert, Button, Form, Input, Select, Switch } from 'antd';

import {
  LOCAL_MODEL_GATEWAY_PROTOCOL_LABEL_KEYS,
  LOCAL_MODEL_GATEWAY_PROTOCOLS,
  resolveDefaultGatewayProtocol,
  type LocalModelGatewayCreateInput,
  type LocalModelGatewayProtocol,
  type LocalModelGatewayView,
} from '../../../../../../../../../../shared/ide/localModelGateway';
import type { ProviderAccount } from '../../../../types/codeCli';
import { useI18n } from '../../../../i18n';
import { SettingsOverlayDrawer } from '../../SettingsOverlayShells';

// info 表单值
export interface LocalModelGatewayFormValues {
  // info 网关名称
  name?: string;
  // info 底层供应商账户 id
  providerId: string;
  // info 底层模型 id
  modelId: string;
  // info 入站协议
  protocol: LocalModelGatewayProtocol;
  // info 是否允许局域网访问
  lanEnabled: boolean;
}

// info 抽屉入参
export interface LocalModelGatewayEditDrawerProps {
  // info 是否打开
  open: boolean;
  // info 编辑目标（null 表示新增）
  gateway: LocalModelGatewayView | null;
  // info 可选底层供应商账户
  accounts: ProviderAccount[];
  // info 提交中
  submitting: boolean;
  // info 关闭抽屉
  onClose: () => void;
  // info 提交（返回是否成功，成功后关闭）
  onSubmit: (values: LocalModelGatewayFormValues, id?: string) => Promise<boolean>;
}

// info 提取账户可选模型（主模型 + 备用模型 + 自定义模型）
function resolveAccountModels(account: ProviderAccount | undefined): string[] {
  if (!account) return [];
  // info 有序集合去重
  const models = new Set<string>();
  if (account.model) models.add(account.model);
  for (const model of account.fallbackModels ?? []) models.add(model);
  for (const model of account.metadata?.customModels ?? []) models.add(model);
  return [...models];
}

// info 本地模型网关新增/编辑抽屉
export function LocalModelGatewayEditDrawer(props: LocalModelGatewayEditDrawerProps) {
  const { open, gateway, accounts, submitting, onClose, onSubmit } = props;
  const { t } = useI18n();
  // info 表单实例
  const [form] = Form.useForm<LocalModelGatewayFormValues>();
  // info 当前选中的供应商 id
  const providerId = Form.useWatch('providerId', form);
  // info 最新账户列表引用（打开时读取，避免账户刷新重置表单）
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;

  // info 当前选中的供应商账户
  const selectedAccount = useMemo(
    () => accounts.find((account) => account.id === providerId),
    [accounts, providerId],
  );

  // info 供应商下拉选项
  const providerOptions = useMemo(
    () => accounts.map((account) => ({ label: account.label, value: account.id })),
    [accounts],
  );

  // info 模型下拉选项（编辑态回填当前模型，避免不在账户清单时丢失）
  const modelOptions = useMemo(() => {
    const models = resolveAccountModels(selectedAccount);
    if (gateway && gateway.providerId === providerId && !models.includes(gateway.modelId)) {
      models.unshift(gateway.modelId);
    }
    return models.map((model) => ({ label: model, value: model }));
  }, [selectedAccount, gateway, providerId]);

  // info 协议下拉选项
  const protocolOptions = useMemo(
    () =>
      LOCAL_MODEL_GATEWAY_PROTOCOLS.map((protocol) => ({
        label: t(LOCAL_MODEL_GATEWAY_PROTOCOL_LABEL_KEYS[protocol]),
        value: protocol,
      })),
    [t],
  );

  // info 打开时初始化表单
  useEffect(() => {
    if (!open) return;
    if (gateway) {
      form.setFieldsValue({
        name: gateway.name,
        providerId: gateway.providerId,
        modelId: gateway.modelId,
        protocol: gateway.protocol,
        lanEnabled: gateway.lanEnabled,
      });
      return;
    }
    // info 新增：默认第一个可用账户及其首个模型
    const account = accountsRef.current[0];
    const models = resolveAccountModels(account);
    form.setFieldsValue({
      name: '',
      providerId: account?.id,
      modelId: models[0],
      protocol: resolveDefaultGatewayProtocol(account?.apiProtocol),
      lanEnabled: false,
    });
  }, [open, gateway, form]);

  // info 切换供应商时重置模型与默认协议
  const handleValuesChange = (changed: Partial<LocalModelGatewayFormValues>) => {
    if (!('providerId' in changed)) return;
    // info 新供应商账户
    const account = accounts.find((item) => item.id === changed.providerId);
    const models = resolveAccountModels(account);
    form.setFieldsValue({
      modelId: models[0],
      protocol: resolveDefaultGatewayProtocol(account?.apiProtocol),
    });
  };

  // info 提交表单
  const handleFinish = async (values: LocalModelGatewayFormValues) => {
    const success = await onSubmit(
      {
        name: values.name?.trim() ?? '',
        providerId: values.providerId,
        modelId: values.modelId,
        protocol: values.protocol,
        lanEnabled: values.lanEnabled === true,
      },
      gateway?.id,
    );
    if (success) onClose();
  };

  // info 无可用供应商提示
  const noProviders = accounts.length === 0;

  return (
    <SettingsOverlayDrawer
      open={open}
      onClose={onClose}
      title={gateway ? t('settings.localModelGateway.editTitle') : t('settings.localModelGateway.addTitle')}
      width={520}
      footer={
        <div className="ref-local-gateway-drawer-actions">
          <Button onClick={onClose} disabled={submitting}>
            {t('common.cancel')}
          </Button>
          <Button
            type="primary"
            loading={submitting}
            disabled={noProviders}
            onClick={() => form.submit()}
          >
            {t('common.save')}
          </Button>
        </div>
      }
    >
      {noProviders ? (
        <Alert type="warning" showIcon message={t('settings.localModelGateway.noProviders')} />
      ) : null}
      <Form<LocalModelGatewayFormValues>
        form={form}
        layout="vertical"
        onFinish={handleFinish}
        onValuesChange={handleValuesChange}
        disabled={noProviders}
      >
        <Form.Item
          name="name"
          label={t('settings.localModelGateway.nameLabel')}
        >
          <Input placeholder={t('settings.localModelGateway.namePlaceholder')} />
        </Form.Item>
        <Form.Item
          name="providerId"
          label={t('settings.localModelGateway.providerLabel')}
          rules={[{ required: true, message: t('settings.localModelGateway.providerRequired') }]}
        >
          <Select
            showSearch
            optionFilterProp="label"
            options={providerOptions}
            placeholder={t('settings.localModelGateway.providerPlaceholder')}
          />
        </Form.Item>
        <Form.Item
          name="modelId"
          label={t('settings.localModelGateway.modelLabel')}
          rules={[{ required: true, message: t('settings.localModelGateway.modelRequired') }]}
        >
          {modelOptions.length > 0 ? (
            <Select
              showSearch
              optionFilterProp="label"
              options={modelOptions}
              placeholder={t('settings.localModelGateway.modelPlaceholder')}
            />
          ) : (
            <Input placeholder={t('settings.localModelGateway.modelManualPlaceholder')} />
          )}
        </Form.Item>
        <Form.Item
          name="protocol"
          label={t('settings.localModelGateway.protocolLabel')}
          rules={[{ required: true }]}
        >
          <Select options={protocolOptions} />
        </Form.Item>
        <Form.Item
          name="lanEnabled"
          label={t('settings.localModelGateway.lanLabel')}
          valuePropName="checked"
          extra={t('settings.localModelGateway.lanHint')}
        >
          <Switch />
        </Form.Item>
      </Form>
    </SettingsOverlayDrawer>
  );
}

// info 提交输入联合类型
export type LocalModelGatewaySubmitInput = LocalModelGatewayCreateInput;
