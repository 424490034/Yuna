// info 编码 CLI 面板启用/切换类操作（供应商启用停用、启动入口；旧 selectTool 选中态已删除）
// info 平移改点：writeConfig 文件写 hook 替换 + message 走 useAntdStatic + 删除工具切换逻辑
import { useCallback, useRef } from 'react';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
  isFileConfiguredCli,
  readCliGatewaySource,
  type CliGatewaySource,
} from '../../../../../../../../../shared/types/codeCli';
import type { CliProviderConfig } from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../types/codeCli';
import { useClearCodeCliConfig, useWriteCodeCliConfigFile } from '../../../apis/codeCli';
import { useI18n } from '../../../i18n';
import { useAntdStatic } from '../../../components/settings/codeCli/useAntdStatic';
import { stripModelPrefix } from './useCliPanelPure';

// info 写配置文件请求函数类型（useWriteCodeCliConfigFile 返回的触发函数）
type WriteConfigFileFn = ReturnType<typeof useWriteCodeCliConfigFile>[1];
// info 清配置文件请求函数类型（useClearCodeCliConfig 返回的触发函数）
type ClearConfigFileFn = ReturnType<typeof useClearCodeCliConfig>[1];

// info 启用/切换类操作依赖集合
interface UseCliActionsDeps {
  // info 目标工具 id（视图模型绑定）
  toolId: string;
  // info 是否 DSH 工具（配置由 DSH 服务自身管理，启用/停用不写受管配置文件）
  isDeepSeekHarnessTool: boolean;
  // info 当前启用的 provider id
  currentProviderId: string | null;
  // info 当前工具 provider 配置表
  providerConfigs: Record<string, CliProviderConfig>;
  // info 供应商账户列表（启动入口查找当前 provider）
  accounts: ProviderAccount[];
  // info 当前启用的 provider 配置
  currentProviderConfig: CliProviderConfig | null;
  // info 是否 provider-less 工具
  isProviderless: boolean;
  // info 当前启用的是否网关虚拟条目
  isCurrentGateway: boolean;
  // info 设置启用/停用操作中的 provider id
  setTogglingProviderId: (id: string | null) => void;
  // info 设置当前 provider（写 store current 字段）
  setCurrentProvider: (id: string | null) => Promise<void>;
  // info 打开配置编辑面板
  setEditingProvider: (provider: ProviderAccount | null) => void;
  // info 打开/关闭网关配置面板
  setGatewayConfigOpen: (open: boolean) => void;
  // info 打开/关闭启动对话框
  setLaunchOpen: (open: boolean) => void;
  // info 写配置文件（文件写入语义）
  writeConfigFile: WriteConfigFileFn;
  // info 清除平台受管配置片段
  clearConfigFile: ClearConfigFileFn;
}

// info 启用/切换类操作 hook
export function useCliActions(deps: UseCliActionsDeps) {
  const {
    toolId,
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
    writeConfigFile,
    clearConfigFile,
  } = deps;

  // info 上下文化 message 句柄
  const { message } = useAntdStatic();
  // info i18n 翻译函数（启用/停用失败提示可见文案）
  const { t } = useI18n();
  // info message 以 ref 持有，避免回调依赖随渲染重建
  const messageRef = useRef(message);
  messageRef.current = message;

  // info 写配置并启用 provider（统一错误处理）
  const enableProvider = useCallback(
    async (payload: {
      providerId?: string;
      ownLogin?: boolean;
      gateway?: boolean;
      gatewaySource?: CliGatewaySource;
      gatewayId?: string;
      gatewayModelId?: string;
      gatewayModelProviderId?: string;
      apiKey?: string;
      baseUrl?: string;
      model?: string;
      config?: Record<string, unknown>;
    }) => {
      // info loading 标记落在虚拟条目/真实供应商对应卡片（网关启用时统一标记网关卡）
      setTogglingProviderId(
        payload.ownLogin
          ? CLI_OWN_LOGIN_PROVIDER_ID
          : payload.gateway
            ? CLI_API_GATEWAY_PROVIDER_ID
            : (payload.providerId ?? null),
      );
      try {
        // info DSH 配置由托管服务管理；非文件配置工具（如 Antigravity）仅 env 注入，均不写盘
        if (!isDeepSeekHarnessTool && isFileConfiguredCli(toolId)) {
          const res = await writeConfigFile({ data: { toolId, ...payload } });
          if (!res.data?.data?.success) {
            throw new Error(res.data?.data?.message ?? t('settings.codeCli.panel.enableFailed'));
          }
        }
        // info 启用后选中对应条目（own-login/gateway 选中虚拟条目；其余按 payload.providerId）
        await setCurrentProvider(
          payload.ownLogin
            ? CLI_OWN_LOGIN_PROVIDER_ID
            : payload.gateway
              ? CLI_API_GATEWAY_PROVIDER_ID
              : payload.providerId ?? null,
        );
      } catch (error) {
        messageRef.current.error(
          t('settings.codeCli.panel.enableFailedWithReason', { reason: (error as Error).message }),
        );
      } finally {
        setTogglingProviderId(null);
      }
    },
    [
      toolId,
      isDeepSeekHarnessTool,
      writeConfigFile,
      setCurrentProvider,
      setTogglingProviderId,
      t,
    ],
  );

  // info 启用/停用供应商（写/清配置文件 + 更新 current；own-login/gateway 走专属分支）
  const handleToggleCurrent = useCallback(
    async (provider: ProviderAccount) => {
      // info 停用：清除受管配置片段并取消选中（DSH 配置由服务自身管理，跳过文件清理）
      if (currentProviderId === provider.id) {
        setTogglingProviderId(provider.id);
        try {
          if (!isDeepSeekHarnessTool && isFileConfiguredCli(toolId)) {
            await clearConfigFile({ data: { toolId } });
          }
          await setCurrentProvider(null);
        } catch {
          messageRef.current.error(t('settings.codeCli.panel.disableFailed'));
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
        // info 已配置网关：按网关 id + 裸模型启用（运行时实时解析地址）
        if (readCliGatewaySource(gatewayCfg?.config) === 'configured') {
          const gatewayId =
            typeof gatewayCfg?.config?.gatewayId === 'string'
              ? gatewayCfg.config.gatewayId
              : null;
          const gatewayModelId =
            typeof gatewayCfg?.config?.gatewayModelId === 'string'
              ? gatewayCfg.config.gatewayModelId
              : null;
          if (gatewayId && gatewayModelId) {
            const gatewayModelProviderId =
              typeof gatewayCfg?.config?.gatewayModelProviderId === 'string'
                ? gatewayCfg.config.gatewayModelProviderId
                : undefined;
            await enableProvider({
              providerId: gatewayModelProviderId,
              gateway: true,
              gatewaySource: 'configured',
              gatewayId,
              gatewayModelId,
              gatewayModelProviderId,
            });
          } else {
            setGatewayConfigOpen(true);
          }
          return;
        }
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
      toolId,
      isDeepSeekHarnessTool,
      clearConfigFile,
      setCurrentProvider,
      enableProvider,
      setEditingProvider,
      setGatewayConfigOpen,
      setTogglingProviderId,
      t,
    ],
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
    handleStart,
  };
}
