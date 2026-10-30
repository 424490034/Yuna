// info 编码 CLI 面板配置提交类操作（参数面板提交 + 网关配置提交）

import { useCallback } from 'react';
import { CLI_API_GATEWAY_PROVIDER_ID, CodeCli } from '../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../openclaw/lib/providers';
import { useWriteCodeCliConfig } from '../../../../../../apis/aiRuntime/codeCli';
import type { CliProviderConfig } from '../../../../../../../../shared/types/codeCli';
import { stripModelPrefix } from './utils';

// info 写配置请求函数类型（useWriteCodeCliConfig 返回的触发函数）
type WriteConfigFn = ReturnType<typeof useWriteCodeCliConfig>[1];

// info 配置提交类操作依赖集合
interface UseCliConfigSubmitDeps {
  selectedCliTool: string;
  currentProviderId: string | null;
  editingProvider: ProviderAccount | null;
  upsertProviderConfig: (
    providerId: string,
    partial: Pick<CliProviderConfig, 'modelId'> & Partial<CliProviderConfig>,
  ) => Promise<string>;
  writeConfig: WriteConfigFn;
}

// info 配置提交类操作 hook
export function useCliConfigSubmit(deps: UseCliConfigSubmitDeps) {
  const { selectedCliTool, currentProviderId, editingProvider, upsertProviderConfig, writeConfig } =
    deps;

  // info 配置面板提交：保存配置，当前项同步写配置文件（detailed 模式 noPrimaryModel，不写主模型）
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
      // info 多模态（图片输入）开关（缺省不改写既有值）
      supportsImage?: boolean;
      // info 1M 上下文开关（缺省不改写既有值）
      maxContext?: boolean;
      // info 启动参数（空串显式清空）
      parameters?: string;
    }) => {
      const {
        modelId,
        config,
        modelMeta,
        noPrimaryModel,
        supportsImage,
        maxContext,
        parameters,
      } = input;
      if (!editingProvider) return;
      await upsertProviderConfig(editingProvider.id, {
        modelId,
        config,
        // info 模型能力三字段仅在显式携带时写入，缺省由 upsert 保留既有值
        ...(supportsImage !== undefined ? { supportsImage } : {}),
        ...(maxContext !== undefined ? { maxContext } : {}),
        ...(parameters !== undefined ? { parameters } : {}),
      });
      // info DSH 配置由托管服务自身管理，保存仅落 preference，不写配置文件
      if (
        currentProviderId === editingProvider.id &&
        selectedCliTool !== CodeCli.DEEPSEEK_HARNESS
      ) {
        const res = await writeConfig({
          data: {
            toolId: selectedCliTool,
            providerId: editingProvider.id,
            // info 携带 configBlob，保证权限模式/推理开关等工具参数真实落盘
            config,
            // info 透传用户所选模型（剥离目录前缀），避免落盘回退账户默认模型
            model: modelId ? stripModelPrefix(modelId, editingProvider.id) : undefined,
            // info detailed 模式显式传标志，后端跳过主模型回退/校验
            noPrimaryModel,
            modelMeta,
          },
        });
        if (!res.data?.data?.success) {
          throw new Error(res.data?.data?.message ?? '配置写入失败');
        }
      }
    },
    [editingProvider, upsertProviderConfig, currentProviderId, selectedCliTool, writeConfig],
  );

  // info 网关配置提交：保存底层供应商 + 模型，若网关已是当前项则立即写配置启用
  const handleGatewaySubmit = useCallback(
    async (input: {
      modelId: string;
      providerId: string;
      config: Record<string, unknown>;
      modelMeta?: {
        modelLabel?: string;
        contextWindow?: number;
        supportsReasoning?: boolean;
        supportsImage?: boolean;
      };
      // info 多模态（图片输入）开关（缺省不改写既有值）
      supportsImage?: boolean;
      // info 1M 上下文开关（缺省不改写既有值）
      maxContext?: boolean;
      // info 启动参数（空串显式清空）
      parameters?: string;
    }) => {
      await upsertProviderConfig(CLI_API_GATEWAY_PROVIDER_ID, {
        modelId: input.modelId,
        config: input.config,
        // info 模型能力三字段仅在显式携带时写入，缺省由 upsert 保留既有值
        ...(input.supportsImage !== undefined
          ? { supportsImage: input.supportsImage }
          : {}),
        ...(input.maxContext !== undefined
          ? { maxContext: input.maxContext }
          : {}),
        ...(input.parameters !== undefined ? { parameters: input.parameters } : {}),
      });
      // info DSH 配置由托管服务自身管理，保存仅落 preference，不写配置文件
      if (
        currentProviderId === CLI_API_GATEWAY_PROVIDER_ID &&
        selectedCliTool !== CodeCli.DEEPSEEK_HARNESS
      ) {
        const res = await writeConfig({
          data: {
            toolId: selectedCliTool,
            providerId: input.providerId,
            gateway: true,
            // info 底层供应商前缀剥离，后端拼 providerId:model 地址时不再重复
            model: stripModelPrefix(input.modelId, input.providerId),
            modelMeta: input.modelMeta,
          },
        });
        if (!res.data?.data?.success) {
          throw new Error(res.data?.data?.message ?? '网关配置写入失败');
        }
      }
    },
    [upsertProviderConfig, currentProviderId, selectedCliTool, writeConfig],
  );

  return { handleConfigSubmit, handleGatewaySubmit };
}
