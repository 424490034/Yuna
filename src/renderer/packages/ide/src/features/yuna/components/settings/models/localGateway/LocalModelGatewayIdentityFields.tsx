// info 本地模型网关提供商标识表单：网关级全局身份配方与会话头填充开关

import { Divider, Form, Select, Switch } from 'antd';

import {
  LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITY_LABEL_KEYS,
  LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITIES,
} from '../../../../../../../../../../shared/ide/localModelGateway';
import { useI18n } from '../../../../i18n';

// info 本地模型网关提供商标识表单
export function LocalModelGatewayIdentityFields() {
  const { t } = useI18n();
  // info 当前选中身份（控制填充开关显隐）
  const identity = Form.useWatch('providerIdentity');
  // info 提供商标识选项（default/预置配方）
  const identityOptions = LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITIES.map((identity) => ({
    label: t(LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITY_LABEL_KEYS[identity]),
    value: identity,
  }));

  return (
    <>
      <Divider plain>{t('settings.localModelGateway.identityTitle')}</Divider>
      <Form.Item
        name="providerIdentity"
        label={t('settings.localModelGateway.identityLabel')}
        extra={t('settings.localModelGateway.identityHint')}
      >
        <Select options={identityOptions} />
      </Form.Item>
      {/* info 会话头默认填充开关：仅 opencode-go 显示（上游强制会话头，关闭后无头请求原样透传） */}
      {identity === 'opencode-go' ? (
        <Form.Item
          name="identityFillSession"
          label={t('settings.localModelGateway.identityFillSessionLabel')}
          valuePropName="checked"
          extra={t('settings.localModelGateway.identityFillSessionHint')}
        >
          <Switch />
        </Form.Item>
      ) : null}
    </>
  );
}
