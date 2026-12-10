// info 本地模型网关新增/编辑抽屉：模式、供应商分组、协议与降级参数

import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Form, Select, Switch } from 'antd';

import {
  LOCAL_MODEL_GATEWAY_PROTOCOL_LABEL_KEYS,
  LOCAL_MODEL_GATEWAY_PROTOCOLS,
  resolveDefaultGatewayProtocol,
  type LocalModelGatewayMode,
  type LocalModelGatewayProviderBinding,
  type LocalModelGatewayView,
} from '../../../../../../../../../../shared/ide/localModelGateway';
import type { ProviderAccount } from '../../../../types/codeCli';
import { useI18n } from '../../../../i18n';
import { SettingsOverlayDrawer } from '../../SettingsOverlayShells';
import { resolveGatewayAccountModels } from './localModelGatewayAccountModels';
import { LocalModelGatewayBasicFields } from './LocalModelGatewayBasicFields';
import { LocalModelGatewayFailoverFields } from './LocalModelGatewayFailoverFields';
import { LocalModelGatewayIdentityFields } from './LocalModelGatewayIdentityFields';
import type {
  LocalModelGatewayFormValues,
  LocalModelGatewayProviderFormValue,
  LocalModelGatewaySubmitValues,
} from './localModelGatewayFormTypes';
import { LocalModelGatewayProvidersFormList } from './LocalModelGatewayProvidersFormList';

export type {
  LocalModelGatewayFormValues,
  LocalModelGatewayProviderFormValue,
  LocalModelGatewaySubmitValues,
} from './localModelGatewayFormTypes';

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
  onSubmit: (values: LocalModelGatewaySubmitValues, id?: string) => Promise<boolean>;
}

// info 本地模型网关新增/编辑抽屉
export function LocalModelGatewayEditDrawer(props: LocalModelGatewayEditDrawerProps) {
  const { open, gateway, accounts, submitting, onClose, onSubmit } = props;
  const { t } = useI18n();
  // info 表单实例
  const [form] = Form.useForm<LocalModelGatewayFormValues>();
  // info 当前模式
  const mode = (Form.useWatch('mode', form) ?? 'single') as LocalModelGatewayMode;
  // info 当前供应商分组（useWatch 返回值可能为 undefined，稳定为空数组）
  const watchedProviders = Form.useWatch('providers', form) as
    | LocalModelGatewayProviderFormValue[]
    | undefined;
  const providerForms = useMemo(() => watchedProviders ?? [], [watchedProviders]);
  // info 提交失败提示
  const [submitError, setSubmitError] = useState('');
  // info 最新账户列表引用（打开时读取，避免账户刷新重置表单）
  const accountsRef = useRef(accounts);
  accountsRef.current = accounts;

  // info 已被占用的供应商 id
  const selectedProviderIds = useMemo(
    () =>
      new Set(
        providerForms
          .map((item) => item.providerId)
          .filter((id): id is string => typeof id === 'string' && !!id),
      ),
    [providerForms],
  );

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
    setSubmitError('');
    if (gateway) {
      // info 网关级身份回填：取第一个非 default 绑定身份（全局配置写入时同值），全 default 则 default
      const gatewayIdentity =
        gateway.providers
          .flatMap((provider) => provider.models)
          .find((model) => model.providerIdentity)?.providerIdentity ?? 'default';
      const gatewayFillSession =
        gateway.providers
          .flatMap((provider) => provider.models)
          .find((model) => model.identityFillSession === false)?.identityFillSession !==
        false;
      form.setFieldsValue({
        name: gateway.name,
        mode: gateway.mode,
        providers: gateway.providers.map((provider) => ({
          providerId: provider.providerId,
          priority: provider.priority,
          modelBindings: provider.models.map((model) => ({
            modelId: model.modelId,
          })),
        })),
        providerIdentity: gatewayIdentity,
        identityFillSession: gatewayFillSession,
        errorThreshold: gateway.failover.errorThreshold,
        cooldownSeconds: Math.round(gateway.failover.cooldownMs / 1000),
        disableProviderOnFailover: gateway.failover.disableProviderOnFailover,
        protocol: gateway.protocol,
        lanEnabled: gateway.lanEnabled,
      });
      return;
    }
    // info 新增：默认第一个可用账户及其首个模型
    const account = accountsRef.current[0];
    const models = resolveGatewayAccountModels(account);
    form.setFieldsValue({
      name: '',
      mode: 'single',
      providers: [
        {
          providerId: account?.id,
          priority: 1,
          modelBindings: models[0] ? [{ modelId: models[0] }] : [],
        },
      ],
      providerIdentity: 'default',
      identityFillSession: true,
      errorThreshold: 3,
      cooldownSeconds: 60,
      disableProviderOnFailover: true,
      protocol: resolveDefaultGatewayProtocol(account?.apiProtocol),
      lanEnabled: false,
    });
  }, [open, gateway, form]);

  // info 切换模式时收敛供应商分组
  const handleValuesChange = (changed: Partial<LocalModelGatewayFormValues>) => {
    setSubmitError('');
    if (changed.mode === 'single') {
      const list = (form.getFieldValue('providers') ??
        []) as LocalModelGatewayProviderFormValue[];
      if (list.length > 1) {
        form.setFieldValue('providers', list.slice(0, 1));
      }
    }
  };

  // info 提交表单
  const handleFinish = async (values: LocalModelGatewayFormValues) => {
    const providers: LocalModelGatewayProviderBinding[] = [];
    for (const item of values.providers ?? []) {
      const bindings = (item.modelBindings ?? []).filter(
        (binding): binding is NonNullable<
          LocalModelGatewayProviderFormValue['modelBindings']
        >[number] & { modelId: string } => !!binding?.modelId,
      );
      if (!item.providerId || bindings.length === 0) continue;
      const account = accounts.find((entry) => entry.id === item.providerId);
      // info 保留已有模型展示名，避免编辑时被模型 id 覆盖
      const existingProvider = gateway?.providers.find(
        (entry) => entry.providerId === item.providerId,
      );
      providers.push({
        providerId: item.providerId,
        providerLabel: account?.label ?? item.providerId,
        priority: item.priority ?? 1,
        models: bindings.map((binding) => ({
          modelId: binding.modelId,
          modelLabel:
            existingProvider?.models.find((model) => model.modelId === binding.modelId)
              ?.modelLabel ?? binding.modelId,
          // info 网关级全局身份写入每个绑定；default 不落盘（归一化侧同规则）
          ...(values.providerIdentity && values.providerIdentity !== 'default'
            ? { providerIdentity: values.providerIdentity }
            : {}),
          // info 会话头填充开关仅 opencode-go 且显式 false 落盘（缺省 true 同归一化规则）
          ...(values.providerIdentity === 'opencode-go' && values.identityFillSession === false
            ? { identityFillSession: false }
            : {}),
        })),
      });
    }
    if (providers.length === 0) {
      setSubmitError(t('settings.localModelGateway.providersRequired'));
      return;
    }
    // info 生效模式：多供应商优先；单供应商模式优先级固定为 1（界面不展示优先级）
    const effectiveMode: LocalModelGatewayMode = providers.length > 1 ? 'multi' : values.mode;
    if (effectiveMode === 'single' && providers.length === 1) {
      providers[0] = { ...providers[0], priority: 1 };
    }
    const success = await onSubmit(
      {
        name: values.name?.trim() ?? '',
        mode: effectiveMode,
        providers,
        failover: {
          errorThreshold: values.errorThreshold ?? 3,
          cooldownMs: Math.max(1, values.cooldownSeconds ?? 60) * 1000,
          disableProviderOnFailover: values.disableProviderOnFailover !== false,
        },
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
      width={560}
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
        initialValues={{
          mode: 'single',
          providerIdentity: 'default',
          identityFillSession: true,
          errorThreshold: 3,
          cooldownSeconds: 60,
          disableProviderOnFailover: true,
        }}
        onFinish={handleFinish}
        onValuesChange={handleValuesChange}
        disabled={noProviders}
      >
        <LocalModelGatewayBasicFields />

        <LocalModelGatewayProvidersFormList
          form={form}
          accounts={accounts}
          mode={mode}
          providerForms={providerForms}
          selectedProviderIds={selectedProviderIds}
        />

        <LocalModelGatewayIdentityFields />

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

        {/* info 降级策略仅在多供应商模式展示：单供应商无可降级目标 */}
        {mode === 'multi' ? <LocalModelGatewayFailoverFields /> : null}

        {submitError ? <Alert type="error" showIcon message={submitError} /> : null}
      </Form>
    </SettingsOverlayDrawer>
  );
}
