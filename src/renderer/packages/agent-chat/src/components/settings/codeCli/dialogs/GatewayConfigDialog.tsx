// info 本地网关配置弹窗（内置 API 网关 / 已配置的本地模型网关两种来源）
// info 内置网关：选择底层供应商 + 模型，由全局 ApiGateway 转发
// info 已配置网关：直接引用「设置 → 模型 → 本地模型网关」中运行中的同协议网关
import styled from 'styled-components';
import { Alert, Button } from 'antd';
import { FontSize } from '../../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { codeCliTheme } from '../codeCliTheme';
import { useI18n } from '../../../../i18n';
import { SettingsOverlayModal } from '../../SettingsOverlayShells';
import { ModelCapabilitiesFields } from './ModelCapabilitiesFields';
import { GatewaySourceSwitch } from '../GatewaySourceSwitch';
import {
  BuiltinGatewayFields,
  ConfiguredGatewayFields,
} from './GatewayConfigFields';
import { useGatewayConfigForm } from './useGatewayConfigForm';
import type { GatewayConfigDialogProps } from './gatewayConfig.types';

export type { GatewayConfigDialogProps, GatewayConfigSubmitInput } from './gatewayConfig.types';

// info 面板说明
const Hint = styled.div`
  margin-bottom: 16px;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
  line-height: 1.6;
`;

// info 本地网关配置弹窗
export function GatewayConfigDialog({
  open,
  onClose,
  toolName,
  providers,
  providerConfig,
  models,
  modelFilter,
  isModelsLoading,
  gateways,
  gatewaysLoading,
  onSubmit,
  containerEl,
}: GatewayConfigDialogProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 表单状态与提交逻辑
  const form = useGatewayConfigForm({
    open,
    onClose,
    providers,
    providerConfig,
    models,
    modelFilter,
    gateways,
    onSubmit,
  });

  return (
    <SettingsOverlayModal
      open={open}
      onClose={onClose}
      title={t('settings.codeCli.dialog.gateway.title', { tool: toolName })}
      width={560}
      maskClosable={false}
      getContainer={containerEl ?? undefined}
      footer={
        <div className="ref-builtin-tool-actions">
          <Button onClick={onClose} disabled={form.submitting}>
            {t('settings.codeCli.panel.cancelText')}
          </Button>
          <Button type="primary" onClick={form.handleSubmit} loading={form.submitting}>
            {t('settings.codeCli.dialog.save')}
          </Button>
        </div>
      }
    >
      <Hint>{t('settings.codeCli.dialog.gateway.hint')}</Hint>
      <GatewaySourceSwitch
        source={form.source}
        onChange={form.handleSourceChange}
        disabled={form.submitting}
      />
      {form.source === 'builtin' ? (
        <BuiltinGatewayFields
          providerOptions={form.providerOptions}
          selectedProviderId={form.selectedProviderId}
          onProviderChange={form.handleProviderChange}
          modelOptions={form.modelOptions}
          selectedModelId={form.selectedModelId}
          onModelChange={form.handleModelChange}
          isModelsLoading={isModelsLoading}
        />
      ) : (
        <ConfiguredGatewayFields
          gateways={gateways}
          gatewaysLoading={gatewaysLoading}
          gatewayOptions={form.gatewayOptions}
          selectedGatewayId={form.selectedGatewayId}
          onGatewayChange={form.handleGatewayChange}
          gatewayModelOptions={form.gatewayModelOptions}
          selectedGatewayModelId={form.selectedGatewayModelId}
          onGatewayModelChange={form.handleGatewayModelChange}
          stoppedSelection={!gatewaysLoading && form.stoppedSelection}
        />
      )}
      <ModelCapabilitiesFields
        supportsImage={form.supportsImage}
        maxContext={form.maxContext}
        parameters={form.parameters}
        onSupportsImageChange={(value) => {
          form.setSupportsImage(value);
          form.clearError();
        }}
        onMaxContextChange={(value) => {
          form.setMaxContext(value);
          form.clearError();
        }}
        onParametersChange={(value) => {
          form.setParameters(value);
          form.clearError();
        }}
      />
      {form.configError && <Alert type="error" showIcon message={form.configError} />}
    </SettingsOverlayModal>
  );
}
