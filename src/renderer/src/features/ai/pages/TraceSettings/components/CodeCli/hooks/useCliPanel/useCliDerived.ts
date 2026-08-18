// info 编码 CLI 面板派生状态 hook（activeMeta / 工具分类 / 网关/own-login 判定 / 当前模型名）

import { useEffect, useMemo, useRef } from 'react';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
  CodeCli,
  CliProviderConfig,
  PROVIDERLESS_CLI_TOOLS,
} from '../../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../../../../features/openclaw/lib/providers';
import { CLI_TOOLS } from '../../constants/cliTools';
import { useOpenClawGatewayController } from '../useOpenClawGatewayController';
import type { CodeToolMeta } from '../../types';

// info 供应商/模型展示名称解析函数签名（来自 useConfigMetadata）
type ProviderMetaResolver = (
  provider: ProviderAccount,
  providerConfig?: CliProviderConfig,
) => { providerName: string; modelName: string | undefined };

// info 派生状态输入
interface UseCliDerivedInput {
  selectedCliTool: CodeCli;
  currentProviderId: string | null;
  currentProviderConfig: CliProviderConfig | null;
  providerConfigs: Record<string, CliProviderConfig>;
  accounts: ProviderAccount[];
  resolveProviderMeta: ProviderMetaResolver;
  openclawGateway: ReturnType<typeof useOpenClawGatewayController>;
}

// info 派生状态 hook
export function useCliDerived(input: UseCliDerivedInput) {
  const {
    selectedCliTool,
    currentProviderId,
    currentProviderConfig,
    providerConfigs,
    accounts,
    resolveProviderMeta,
    openclawGateway,
  } = input;

  // info 当前工具元信息（转为 CodeToolMeta 结构）
  const activeMeta = useMemo<CodeToolMeta | undefined>(() => {
    const tool = CLI_TOOLS.find((candidate) => candidate.value === selectedCliTool);
    if (!tool) return undefined;
    return { id: tool.value, label: tool.label, icon: tool.icon };
  }, [selectedCliTool]);
  // info 是否 provider-less 工具（Qoder/Copilot，CLI 内登录）
  const isProviderless = PROVIDERLESS_CLI_TOOLS.has(selectedCliTool);
  // info 是否 OpenClaw 工具（gateway 快捷卡片，不走安装/版本/供应商链路）
  const isOpenClawTool = selectedCliTool === CodeCli.OPENCLAW;
  // info 是否 DeepSeek Harness 工具（托管 Web 服务，启停/打开 UI 走专属控制器）
  const isDeepSeekHarnessTool = selectedCliTool === CodeCli.DEEPSEEK_HARNESS;
  // info 当前启用的是否 own-login 虚拟条目（CLI 自身登录，无需模型）
  const isCurrentOwnLogin = currentProviderId === CLI_OWN_LOGIN_PROVIDER_ID;
  // info 当前启用的是否网关虚拟条目
  const isCurrentGateway = currentProviderId === CLI_API_GATEWAY_PROVIDER_ID;
  // info 网关配置记录（config.gatewayProviderId 为底层供应商，modelId 为所选模型）
  const gatewayConfig = currentProviderId
    ? providerConfigs[currentProviderId]
    : undefined;
  // info 启动前需选择模型提示（已启用但未选模型；own-login 无需模型不提示）
  const showSelectionHint =
    !!currentProviderId && !!currentProviderConfig && !currentProviderConfig.modelId;
  // info 当前模型展示名称
  const currentProviderModelName = useMemo(() => {
    if (!currentProviderId || !currentProviderConfig?.modelId) return undefined;
    const provider = accounts.find((account) => account.id === currentProviderId);
    return provider
      ? resolveProviderMeta(provider, currentProviderConfig).modelName
      : undefined;
  }, [currentProviderId, currentProviderConfig, accounts, resolveProviderMeta]);

  // info OpenClaw gateway 控制器引用（渲染期引用更新，effect 依赖仅 tool 切换，避免循环请求）
  const openclawGatewayRef = useRef(openclawGateway);
  openclawGatewayRef.current = openclawGateway;

  // info 选中 OpenClaw 时启动 gateway 状态轮询，切换其他工具时停止
  useEffect(() => {
    const controller = openclawGatewayRef.current;
    if (isOpenClawTool) controller.startPolling();
    else controller.stopPolling();
  }, [isOpenClawTool]);

  return {
    activeMeta,
    isProviderless,
    isOpenClawTool,
    isDeepSeekHarnessTool,
    isCurrentOwnLogin,
    isCurrentGateway,
    gatewayConfig,
    showSelectionHint,
    currentProviderModelName,
  };
}
