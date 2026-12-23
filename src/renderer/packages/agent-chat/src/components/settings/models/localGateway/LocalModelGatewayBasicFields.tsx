// info 本地模型网关基础字段：名称与单/多供应商模式

import { Form, Input, Radio } from 'antd';

import { useI18n } from '../../../../i18n';

// info 本地模型网关基础字段
export function LocalModelGatewayBasicFields() {
  const { t } = useI18n();

  return (
    <>
      <Form.Item name="name" label={t('settings.localModelGateway.nameLabel')}>
        <Input placeholder={t('settings.localModelGateway.namePlaceholder')} />
      </Form.Item>

      <Form.Item name="mode" label={t('settings.localModelGateway.modeLabel')}>
        <Radio.Group
          optionType="button"
          options={[
            { label: t('settings.localModelGateway.modeSingle'), value: 'single' },
            { label: t('settings.localModelGateway.modeMulti'), value: 'multi' },
          ]}
        />
      </Form.Item>
    </>
  );
}
