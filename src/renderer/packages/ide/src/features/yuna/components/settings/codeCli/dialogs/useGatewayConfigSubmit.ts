// info 网关配置提交逻辑（内置网关 / 已配置网关两种来源的校验与提交）

import { useCallback, useState } from 'react';
import {
  CLI_MAX_CONTEXT_TOKENS,
  type CliGatewaySource,
} from '../../../../../../../../../../shared/types/codeCli';
import type { LocalModelGatewayView } from '../../../../../../../../../../shared/ide/localModelGateway';
import { isSafeLaunchParameters } from '../../../../../../../../../../shared/utils/launchParameters';
import { useI18n } from '../../../../i18n';
import type { ConfigEditModelMeta } from './configEdit.types';
import { findGatewayModelOption } from '../gatewayOptions';
import type { GatewayModelOption } from '../gatewayOptions';
import type { GatewayConfigSubmitInput } from './gatewayConfig.types';

// info 构建模型元数据（1M 开关扩窗）
function buildModelMeta(
  model: ConfigEditModelMeta | undefined,
  supportsImage: boolean,
  maxContext: boolean,
): GatewayConfigSubmitInput['modelMeta'] {
  if (!model) return undefined;
  return {
    modelLabel: model.name,
    contextWindow: maxContext
      ? Math.max(model.contextWindow ?? 0, CLI_MAX_CONTEXT_TOKENS)
      : model.contextWindow,
    supportsReasoning: model.supportsReasoning,
    supportsImage,
  };
}

// info 提交所需表单快照
export interface GatewayConfigSubmitParams {
  source: CliGatewaySource;
  selectedProviderId: string | null;
  selectedModelId: string | null;
  selectedGatewayId: string | null;
  selectedGatewayModelId: string | null;
  gatewayModelOptions: GatewayModelOption[];
  supportsImage: boolean;
  maxContext: boolean;
  parameters: string;
}

// info 提交依赖
interface UseGatewayConfigSubmitDeps {
  models: ConfigEditModelMeta[];
  gateways: LocalModelGatewayView[];
  onSubmit: (input: GatewayConfigSubmitInput) => Promise<void> | void;
  onClose: () => void;
}

// info 网关配置提交 hook
export function useGatewayConfigSubmit({
  models,
  gateways,
  onSubmit,
  onClose,
}: UseGatewayConfigSubmitDeps) {
  const { t } = useI18n();
  const [submitting, setSubmitting] = useState(false);
  const [configError, setConfigError] = useState('');

  // info 清空校验错误
  const clearError = useCallback(() => setConfigError(''), []);

  // info 提交表单
  const submit = useCallback(
    async (params: GatewayConfigSubmitParams): Promise<void> => {
      const trimmedParameters = params.parameters.trim();
      if (trimmedParameters && !isSafeLaunchParameters(trimmedParameters)) {
        setConfigError(t('settings.codeCli.dialog.launch.parametersUnsafe'));
        return;
      }
      if (params.source === 'builtin') {
        if (!params.selectedProviderId) {
          setConfigError(t('settings.codeCli.dialog.gateway.selectProviderFirst'));
          return;
        }
        if (!params.selectedModelId) {
          setConfigError(t('settings.codeCli.dialog.selectModelFirst'));
          return;
        }
        const modelMeta = models.find((model) => model.id === params.selectedModelId);
        setSubmitting(true);
        try {
          await onSubmit({
            modelId: params.selectedModelId,
            providerId: params.selectedProviderId,
            gatewaySource: 'builtin',
            config: { gatewayProviderId: params.selectedProviderId },
            modelMeta: buildModelMeta(modelMeta, params.supportsImage, params.maxContext),
            supportsImage: params.supportsImage,
            maxContext: params.maxContext,
            parameters: trimmedParameters,
          });
          onClose();
        } catch (error) {
          setConfigError(
            error instanceof Error && error.message
              ? error.message
              : t('settings.codeCli.dialog.saveFailedRetry'),
          );
        } finally {
          setSubmitting(false);
        }
        return;
      }
      const gateway = gateways.find((item) => item.id === params.selectedGatewayId);
      const gatewayModel = findGatewayModelOption(
        params.gatewayModelOptions,
        params.selectedGatewayModelId,
      );
      if (!gateway) {
        setConfigError(t('settings.codeCli.dialog.gateway.gatewaySelectFirst'));
        return;
      }
      if (!gatewayModel) {
        setConfigError(t('settings.codeCli.dialog.gateway.gatewayModelRequired'));
        return;
      }
      const modelMeta = models.find(
        (model) =>
          model.id === `${gatewayModel.providerId}/${gatewayModel.modelId}` ||
          model.id === gatewayModel.modelId,
      );
      setSubmitting(true);
      try {
        await onSubmit({
          modelId: `${gatewayModel.providerId}/${gatewayModel.modelId}`,
          providerId: gatewayModel.providerId,
          gatewaySource: 'configured',
          gatewayId: gateway.id,
          gatewayModelId: gatewayModel.modelId,
          gatewayModelProviderId: gatewayModel.providerId,
          config: {
            gatewaySource: 'configured',
            gatewayId: gateway.id,
            gatewayModelId: gatewayModel.modelId,
            gatewayModelProviderId: gatewayModel.providerId,
          },
          modelMeta: {
            ...buildModelMeta(modelMeta, params.supportsImage, params.maxContext),
            modelLabel: modelMeta?.name ?? gatewayModel.modelLabel,
          },
          supportsImage: params.supportsImage,
          maxContext: params.maxContext,
          parameters: trimmedParameters,
        });
        onClose();
      } catch (error) {
        setConfigError(
          error instanceof Error && error.message
            ? error.message
            : t('settings.codeCli.dialog.saveFailedRetry'),
        );
      } finally {
        setSubmitting(false);
      }
    },
    [models, gateways, onSubmit, onClose, t],
  );

  return { submitting, configError, clearError, setConfigError, submit };
}
