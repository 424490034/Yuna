// info 本地模型网关降级策略表单：阈值、冷却时间与禁用开关

import { Divider, Form, InputNumber, Switch } from 'antd';

import { useI18n } from '../../../../i18n';

// info 本地模型网关降级策略表单
export function LocalModelGatewayFailoverFields() {
  const { t } = useI18n();

  return (
    <>
      <Divider plain>{t('settings.localModelGateway.failoverTitle')}</Divider>
      <div className="ref-local-gateway-failover-row">
        <Form.Item
          name="errorThreshold"
          label={t('settings.localModelGateway.errorThresholdLabel')}
        >
          <InputNumber min={1} max={10} precision={0} />
        </Form.Item>
        <Form.Item
          name="cooldownSeconds"
          label={t('settings.localModelGateway.cooldownLabel')}
        >
          <InputNumber min={1} max={86400} precision={0} />
        </Form.Item>
      </div>
      <Form.Item
        name="disableProviderOnFailover"
        label={t('settings.localModelGateway.disableProviderLabel')}
        valuePropName="checked"
        extra={t('settings.localModelGateway.disableProviderHint')}
      >
        <Switch />
      </Form.Item>
    </>
  );
}
