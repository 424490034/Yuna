// info 网关配置字段区：内置网关（供应商+模型）/ 已配置网关（网关+模型）

import styled from 'styled-components';
import { Alert, Select, Spin } from 'antd';
import type { LocalModelGatewayView } from '../../../../../../../../../../shared/ide/localModelGateway';
import { useI18n } from '../../../../i18n';
import { FieldLabel, FormSection } from './configEdit.styles';
import { getPopupContainerOfTrigger } from './configEdit.utils';
import type { GatewayModelOption } from '../gatewayOptions';

// info 下拉占满整行
const StyledSelect = styled(Select<string>)`
  width: 100%;
`;

// info 内置网关字段 Props
export interface BuiltinGatewayFieldsProps {
  // info 底层供应商选项
  providerOptions: { label: string; value: string }[];
  // info 选中的底层供应商 id
  selectedProviderId: string | null;
  // info 供应商变更回调
  onProviderChange: (providerId: string) => void;
  // info 模型选项
  modelOptions: { label: string; value: string }[];
  // info 选中的模型 id
  selectedModelId: string | null;
  // info 模型变更回调
  onModelChange: (modelId: string) => void;
  // info 模型加载中
  isModelsLoading: boolean;
}

// info 内置网关字段区
export function BuiltinGatewayFields({
  providerOptions,
  selectedProviderId,
  onProviderChange,
  modelOptions,
  selectedModelId,
  onModelChange,
  isModelsLoading,
}: BuiltinGatewayFieldsProps) {
  const { t } = useI18n();
  return (
    <>
      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.gateway.providerLabel')}</FieldLabel>
        {providerOptions.length === 0 ? (
          <Alert
            type="warning"
            showIcon
            message={t('settings.codeCli.dialog.gateway.noProviders')}
          />
        ) : (
          <StyledSelect
            placeholder={t('settings.codeCli.dialog.gateway.providerPlaceholder')}
            value={selectedProviderId ?? undefined}
            onChange={onProviderChange}
            options={providerOptions}
            showSearch
            optionFilterProp="label"
            getPopupContainer={getPopupContainerOfTrigger}
          />
        )}
      </FormSection>
      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.modelLabel')}</FieldLabel>
        {isModelsLoading ? (
          <Spin size="small" />
        ) : (
          <StyledSelect
            placeholder={
              selectedProviderId
                ? t('settings.codeCli.dialog.selectModelPlaceholder')
                : t('settings.codeCli.dialog.gateway.selectModelBlocked')
            }
            value={selectedModelId ?? undefined}
            onChange={onModelChange}
            options={modelOptions}
            showSearch
            optionFilterProp="label"
            disabled={!selectedProviderId}
            getPopupContainer={getPopupContainerOfTrigger}
          />
        )}
      </FormSection>
    </>
  );
}

// info 已配置网关字段 Props
export interface ConfiguredGatewayFieldsProps {
  // info 运行中的兼容网关列表
  gateways: LocalModelGatewayView[];
  // info 网关列表加载中
  gatewaysLoading: boolean;
  // info 网关下拉选项
  gatewayOptions: { label: string; value: string }[];
  // info 选中的网关 id
  selectedGatewayId: string | null;
  // info 网关变更回调
  onGatewayChange: (gatewayId: string) => void;
  // info 网关模型选项
  gatewayModelOptions: GatewayModelOption[];
  // info 选中的裸模型 id
  selectedGatewayModelId: string | null;
  // info 网关模型变更回调
  onGatewayModelChange: (modelId: string) => void;
  // info 已选网关但已不在运行列表
  stoppedSelection: boolean;
}

// info 已配置网关字段区
export function ConfiguredGatewayFields({
  gateways,
  gatewaysLoading,
  gatewayOptions,
  selectedGatewayId,
  onGatewayChange,
  gatewayModelOptions,
  selectedGatewayModelId,
  onGatewayModelChange,
  stoppedSelection,
}: ConfiguredGatewayFieldsProps) {
  const { t } = useI18n();
  return (
    <>
      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.gateway.gatewayLabel')}</FieldLabel>
        {gatewaysLoading ? (
          <Spin size="small" />
        ) : gateways.length === 0 ? (
          <Alert
            type="warning"
            showIcon
            message={t('settings.codeCli.dialog.gateway.gatewayEmpty')}
          />
        ) : (
          <StyledSelect
            placeholder={t('settings.codeCli.dialog.gateway.gatewayPlaceholder')}
            value={selectedGatewayId ?? undefined}
            onChange={onGatewayChange}
            options={gatewayOptions}
            showSearch
            optionFilterProp="label"
            getPopupContainer={getPopupContainerOfTrigger}
          />
        )}
        {stoppedSelection && (
          <Alert
            type="warning"
            showIcon
            message={t('settings.codeCli.dialog.gateway.gatewayStopped')}
          />
        )}
      </FormSection>
      <FormSection>
        <FieldLabel>{t('settings.codeCli.dialog.gateway.gatewayModelLabel')}</FieldLabel>
        <StyledSelect
          placeholder={
            selectedGatewayId
              ? t('settings.codeCli.dialog.gateway.gatewayModelPlaceholder')
              : t('settings.codeCli.dialog.gateway.gatewayModelBlocked')
          }
          value={selectedGatewayModelId ?? undefined}
          onChange={onGatewayModelChange}
          options={gatewayModelOptions.map((option) => ({
            label: option.label,
            value: option.value,
          }))}
          showSearch
          optionFilterProp="label"
          disabled={!selectedGatewayId || gatewayModelOptions.length === 0}
          getPopupContainer={getPopupContainerOfTrigger}
        />
      </FormSection>
    </>
  );
}
