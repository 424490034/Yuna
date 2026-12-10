// info 编码 CLI 面板配置提交类操作（参数面板提交 + 网关配置提交）
// info 平移改点：preference 落 store（core.writeConfig），配置文件写走 useWriteCodeCliConfigFile
import { useCallback } from 'react';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CodeCli,
  isFileConfiguredCli,
} from '../../../../../../../../../shared/types/codeCli';
import type { CliProviderConfig } from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../types/codeCli';
import { useWriteCodeCliConfigFile } from '../../../apis/codeCli';
import { useI18n } from '../../../i18n';
import { stripModelPrefix } from './useCliPanelPure';
import type { GatewaySubmitInput } from './toolViewModel.types';

// info 写配置文件请求函数类型（useWriteCodeCliConfigFile 返回的触发函数）
type WriteConfigFileFn = ReturnType<typeof useWriteCodeCliConfigFile>[1];

// info 配置提交类操作依赖集合
interface UseCliConfigSubmitDeps {
  // info 目标工具 id（视图模型绑定）
  toolId: string;
  // info 当前启用的 provider id
  currentProviderId: string | null;
  // info 配置编辑面板编辑中的供应商
  editingProvider: ProviderAccount | null;
  // info 更新 provider 配置（写 store providers 字段）
  upsertProviderConfig: (
    providerId: string,
    partial: Pick<CliProviderConfig, 'modelId'> & Partial<CliProviderConfig>,
  ) => Promise<string>;
  // info 写配置文件（文件写入语义）
  writeConfigFile: WriteConfigFileFn;
}

// info 配置提交类操作 hook
export function useCliConfigSubmit(deps: UseCliConfigSubmitDeps) {
  const { toolId, currentProviderId, editingProvider, upsertProviderConfig, writeConfigFile } =
    deps;
  // info i18n 翻译函数（报错提示国际化）
  const { t } = useI18n();

  // info 配置面板提交：保存配置到 store，当前项同步写配置文件（detailed 模式 noPrimaryModel，不写主模型）
  const handleConfigSubmit = useCallback(
    async (input: {
      modelId: string | null;
      config: Record<string, unknown>;
      modelMeta?: {
        modelLabel?: string;
        contextWindow?: number;
        supportsReasoning?: boolean;
        supportsImage?: boolean;
      };
      // info Claude detailed 模式：不写主模型（角色模型写 env）
      noPrimaryModel?: boolean;
      // info 多模态开关值（写入 providerConfig.supportsImage）
      supportsImage?: boolean;
      // info 1M 上下文开关值（写入 providerConfig.maxContext）
      maxContext?: boolean;
      // info 启动参数（写入 providerConfig.parameters，空串表示清空）
      parameters?: string;
    }) => {
      const { modelId, config, modelMeta, noPrimaryModel } = input;
      // info 未打开编辑面板时无提交目标
      if (!editingProvider) return;
      // info 模型能力三字段仅在显式携带时写入 partial（缺省由 upsert 保留 existing）
      const providerPartial: Pick<CliProviderConfig, 'modelId'> & Partial<CliProviderConfig> = {
        modelId,
        config,
        ...(input.supportsImage !== undefined ? { supportsImage: input.supportsImage } : {}),
        ...(input.maxContext !== undefined ? { maxContext: input.maxContext } : {}),
        ...(input.parameters !== undefined ? { parameters: input.parameters } : {}),
      };
      // info 先落 store（面板状态即时刷新）
      await upsertProviderConfig(editingProvider.id, providerPartial);
      // info DSH 配置由托管服务自身管理，保存仅落 store，不写配置文件
      if (
        currentProviderId === editingProvider.id &&
        toolId !== CodeCli.DEEPSEEK_HARNESS &&
        isFileConfiguredCli(toolId)
      ) {
        const res = await writeConfigFile({
          data: {
            toolId,
            providerId: editingProvider.id,
            // info 携带 config，保证权限模式/推理开关等工具参数真实落盘
            config,
            // info 透传用户所选模型（剥离目录前缀），避免落盘回退账户默认模型
            model: modelId ? stripModelPrefix(modelId, editingProvider.id) : undefined,
            // info detailed 模式显式传标志，后端跳过主模型回退/校验
            noPrimaryModel,
            modelMeta,
          },
        });
        if (!res.data?.data?.success) {
          throw new Error(res.data?.data?.message ?? t('settings.codeCli.panel.configWriteFailed'));
        }
      }
    },
    [editingProvider, upsertProviderConfig, currentProviderId, toolId, writeConfigFile, t],
  );

  // info 网关配置提交：保存网关来源/选择，若网关已是当前项则立即写配置启用
  const handleGatewaySubmit = useCallback(
    async (input: GatewaySubmitInput) => {
      // info 模型能力三字段仅在显式携带时写入 partial（缺省由 upsert 保留 existing）
      const providerPartial: Pick<CliProviderConfig, 'modelId'> & Partial<CliProviderConfig> = {
        modelId: input.modelId,
        config: input.config,
        ...(input.supportsImage !== undefined ? { supportsImage: input.supportsImage } : {}),
        ...(input.maxContext !== undefined ? { maxContext: input.maxContext } : {}),
        ...(input.parameters !== undefined ? { parameters: input.parameters } : {}),
      };
      // info 先落 store（网关虚拟条目配置）
      await upsertProviderConfig(CLI_API_GATEWAY_PROVIDER_ID, providerPartial);
      // info DSH 配置由托管服务自身管理，保存仅落 store，不写配置文件
      if (
        currentProviderId === CLI_API_GATEWAY_PROVIDER_ID &&
        toolId !== CodeCli.DEEPSEEK_HARNESS &&
        isFileConfiguredCli(toolId)
      ) {
        // info 已配置网关：运行时按 id + 裸模型实时解析，不写底层供应商地址
        const isConfigured = input.gatewaySource === 'configured';
        const res = await writeConfigFile({
          data: {
            toolId,
            providerId: input.providerId,
            gateway: true,
            ...(isConfigured
              ? {
                  gatewaySource: 'configured' as const,
                  gatewayId: input.gatewayId,
                  gatewayModelId: input.gatewayModelId,
                  // info 锁定配置时选定的底层供应商（providerId:modelId 地址语义）
                  gatewayModelProviderId: input.gatewayModelProviderId,
                }
              : {}),
            model: isConfigured
              ? input.gatewayModelId
              : stripModelPrefix(input.modelId, input.providerId),
            modelMeta: input.modelMeta,
          },
        });
        if (!res.data?.data?.success) {
          throw new Error(
            res.data?.data?.message ?? t('settings.codeCli.panel.gatewayConfigWriteFailed'),
          );
        }
      }
    },
    [upsertProviderConfig, currentProviderId, toolId, writeConfigFile, t],
  );

  return { handleConfigSubmit, handleGatewaySubmit };
}
