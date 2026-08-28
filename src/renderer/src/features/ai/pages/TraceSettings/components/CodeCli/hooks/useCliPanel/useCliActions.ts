// info 编码 CLI 面板启用/切换类操作（供应商切换、工具切换、启动入口）

import { useCallback } from 'react';
import { message } from 'antd';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
  CliProviderConfig,
} from '../../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../../../../features/openclaw/lib/providers';
import {
  useClearCodeCliConfig,
  useWriteCodeCliConfig,
} from '../../../../../../../../apis/aiRuntime/codeCli';
import { stripModelPrefix } from './utils';

// info 写配置请求函数类型（useWriteCodeCliConfig 返回的触发函数）
type WriteConfigFn = ReturnType<typeof useWriteCodeCliConfig>[1];
// info 清配置请求函数类型（useClearCodeCliConfig 返回的触发函数）
type ClearConfigFn = ReturnType<typeof useClearCodeCliConfig>[1];

// info 启用/切换类操作依赖集合
interface UseCliActionsDeps {
  selectedCliTool: string;
  // info 是否 DSH 工具（配置由 DSH 服务自身管理，启用/停用不写受管配置文件）
  isDeepSeekHarnessTool: boolean;
  currentProviderId: string | null;
  providerConfigs: Record<string, CliProviderConfig>;
  accounts: ProviderAccount[];
  currentProviderConfig: CliProviderConfig | null;
  isProviderless: boolean;
  isCurrentGateway: boolean;
  setTogglingProviderId: (id: string | null) => void;
  setCurrentProvider: (id: string | null) => Promise<void>;
  setEditingProvider: (provider: ProviderAccount | null) => void;
  setGatewayConfigOpen: (open: boolean) => void;
  setLaunchOpen: (open: boolean) => void;
  selectTool: (tool: string) => void;
  writeConfig: WriteConfigFn;
  clearConfig: ClearConfigFn;
}

// info 启用/切换类操作 hook
export function useCliActions(deps: UseCliActionsDeps) {
  const {
    selectedCliTool,
    isDeepSeekHarnessTool,
    currentProviderId,
    providerConfigs,
    accounts,
    currentProviderConfig,
    isProviderless,
    isCurrentGateway,
    setTogglingProviderId,
    setCurrentProvider,
    setEditingProvider,
    setGatewayConfigOpen,
    setLaunchOpen,
    selectTool,
    writeConfig,
    clearConfig,
  } = deps;

  // info 写配置并启用 provider（统一错误处理）
  const enableProvider = useCallback(
    async (payload: {
      providerId?: string;
      ownLogin?: boolean;
      gateway?: boolean;
      apiKey?: string;
      baseUrl?: string;
      model?: string;
      config?: Record<string, unknown>;
    }) => {
      setTogglingProviderId(payload.providerId ?? CLI_OWN_LOGIN_PROVIDER_ID);
      try {
        // info DSH 配置不走平台写盘（DSH 由托管服务在启动时注入环境变量），
        // info 启用仅切换选中条目，不写配置文件
        if (!isDeepSeekHarnessTool) {
          const res = await writeConfig({ data: { toolId: selectedCliTool, ...payload } });
          if (!res.data?.data?.success) {
            throw new Error(res.data?.data?.message ?? '启用失败');
          }
        }
        // info 启用后选中对应条目（own-login 选中虚拟条目；gateway 选中网关虚拟条目；其余按 payload.providerId）
        setCurrentProvider(
          payload.ownLogin
            ? CLI_OWN_LOGIN_PROVIDER_ID
            : payload.gateway
              ? CLI_API_GATEWAY_PROVIDER_ID
              : payload.providerId ?? null,
        );
      } catch (error) {
        message.error(`启用失败：${(error as Error).message}`);
      } finally {
        setTogglingProviderId(null);
      }
    },
    [
      selectedCliTool,
      isDeepSeekHarnessTool,
      writeConfig,
      setCurrentProvider,
      setTogglingProviderId,
    ],
  );

  // info 启用/停用供应商（写/清配置文件 + 更新 current；own-login/gateway 走专属分支）
  const handleToggleCurrent = useCallback(
    async (provider: ProviderAccount) => {
      // info 停用：清除受管配置片段并取消选中（DSH 配置由服务自身管理，跳过文件清理）
      if (currentProviderId === provider.id) {
        setTogglingProviderId(provider.id);
        try {
          if (!isDeepSeekHarnessTool) {
            await clearConfig({ data: { toolId: selectedCliTool } });
          }
          setCurrentProvider(null);
        } catch {
          message.error('停用失败');
        } finally {
          setTogglingProviderId(null);
        }
        return;
      }
      // info own-login：CLI 使用自身登录态，仅写入工具参数（剥离受管凭证/模型键）
      if (provider.id === CLI_OWN_LOGIN_PROVIDER_ID) {
        await enableProvider({
          ownLogin: true,
          providerId: CLI_OWN_LOGIN_PROVIDER_ID,
          config: providerConfigs[provider.id]?.config,
        });
        return;
      }
      // info 网关条目：已有底层供应商 + 模型直接启用，否则打开网关配置面板
      if (provider.id === CLI_API_GATEWAY_PROVIDER_ID) {
        const gatewayCfg = providerConfigs[provider.id];
        const gatewayProviderId =
          typeof gatewayCfg?.config?.gatewayProviderId === 'string'
            ? gatewayCfg.config.gatewayProviderId
            : null;
        if (gatewayProviderId && gatewayCfg?.modelId) {
          await enableProvider({
            providerId: gatewayProviderId,
            gateway: true,
            // info 网关底层供应商前缀剥离，避免写盘时叠加 providerId 前缀
            model: stripModelPrefix(gatewayCfg.modelId, gatewayProviderId),
          });
        } else {
          setGatewayConfigOpen(true);
        }
        return;
      }
      // info 已选模型：写配置文件并启用（透传用户所选模型，避免回退账户默认模型）
      const selectedModelId = providerConfigs[provider.id]?.modelId;
      if (selectedModelId) {
        await enableProvider({
          providerId: provider.id,
          model: stripModelPrefix(selectedModelId, provider.id),
        });
        return;
      }
      // info 未选模型：打开配置面板选择
      setEditingProvider(provider);
    },
    [
      currentProviderId,
      providerConfigs,
      selectedCliTool,
      isDeepSeekHarnessTool,
      clearConfig,
      setCurrentProvider,
      enableProvider,
      setEditingProvider,
      setGatewayConfigOpen,
      setTogglingProviderId,
    ],
  );

  // info 切换工具：清理弹窗/编辑态，避免配置错写入其他工具
  const handleSelectTool = useCallback(
    (tool: string) => {
      setEditingProvider(null);
      setLaunchOpen(false);
      setGatewayConfigOpen(false);
      selectTool(tool);
    },
    [setEditingProvider, setLaunchOpen, setGatewayConfigOpen, selectTool],
  );

  // info 启动入口：provider-less 直接启动；已启用未选模型先补选模型（own-login 无需模型；gateway 打开网关配置面板）
  const handleStart = useCallback(() => {
    if (isCurrentGateway && !currentProviderConfig?.modelId) {
      setGatewayConfigOpen(true);
      return;
    }
    if (!isProviderless && currentProviderId && !currentProviderConfig?.modelId) {
      const provider = accounts.find((account) => account.id === currentProviderId);
      if (provider) {
        setEditingProvider(provider);
        return;
      }
    }
    setLaunchOpen(true);
  }, [
    isProviderless,
    currentProviderId,
    currentProviderConfig?.modelId,
    accounts,
    isCurrentGateway,
    setEditingProvider,
    setGatewayConfigOpen,
    setLaunchOpen,
  ]);

  return {
    enableProvider,
    handleToggleCurrent,
    handleSelectTool,
    handleStart,
  };
}
