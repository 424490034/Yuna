// info 编码 CLI 面板业务逻辑 hook（状态组装 + 操作编排，适配 yuan 供应商体系）

import { useMemo, useState } from 'react';
import { message } from 'antd';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  GATEWAY_CAPABLE_CLI_TOOLS,
  LOGIN_CAPABLE_CLI_TOOLS,
} from '../../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../../../../features/openclaw/lib/providers';
import { useProviderStore } from '../../../../../../../../features/openclaw/stores/providers';
import {
  useClearCodeCliConfig,
  useGetAvailableTerminals,
  useLaunchCodeCliTool,
  useWriteCodeCliConfig,
} from '../../../../../../../../apis/aiRuntime/codeCli';
import { CLI_TOOL_IDS } from '../../constants/cliTools';
import {
  OWN_LOGIN_PROVIDER,
  buildGatewayProviderAccount,
} from '../../constants/cliVirtualProviders';
import { useCliToolInstall } from '../useCliToolInstall';
import { useCliVersionStatuses } from '../useCliVersionStatuses';
import { useCodeCli } from '../useCodeCli';
import { useConfigMetadata } from '../useConfigMetadata';
import { useDeepSeekHarnessController } from '../useDeepSeekHarnessController';
import { useOpenClawGatewayController } from '../useOpenClawGatewayController';
import { useSortedSupportedProviders } from '../useSortedSupportedProviders';
import { useProviderSummaries } from './useProviderSummaries';
import { useCliDerived } from './useCliDerived';
import { useCliActions } from './useCliActions';
import { useCliConfigSubmit } from './useCliConfigSubmit';
import { useCliLaunchActions } from './useCliLaunchActions';
import { buildVersionCard } from './versionCard';

// info 编码 CLI 面板业务逻辑 hook
export function useCliPanel() {
  // info 全局编码 CLI 状态（per-tool 配置 + 写队列）
  const {
    configs,
    selectedCliTool,
    currentToolState,
    currentProviderId,
    currentProviderConfig,
    providerConfigs,
    directory,
    selectedTerminal,
    upsertProviderConfig,
    setCurrentProvider,
    reorderProviders,
    selectTool,
    setTerminal,
    setDirectory,
    selectFolder,
    refreshConfigs,
  } = useCodeCli();

  // info 供应商账户列表
  const accounts = useProviderStore((state) => state.accounts);
  // info 工具安装/升级/卸载操作
  const { install, upgrade, remove, installingTools, upgradingTools, installError } =
    useCliToolInstall();
  // info 当前工具的安装错误（仅展示归属当前工具的失败信息，避免串到其他工具）
  const currentInstallError =
    installError?.toolId === selectedCliTool ? installError.message : undefined;
  // info 工具版本状态聚合
  const statuses = useCliVersionStatuses(CLI_TOOL_IDS, configs);
  // info 配置元信息（模型目录 + 协议过滤 + 展示名称）
  const {
    models,
    filterProviders,
    makeModelFilter,
    resolveProviderMeta,
    isLoading: modelsLoading,
  } = useConfigMetadata(selectedCliTool);
  // info 过滤 + sortIndex 排序供应商
  // info 虚拟条目（own-login / 本地网关）置于列表前部，参与排序但不经过 filterProviders
  const showOwnLoginCard = LOGIN_CAPABLE_CLI_TOOLS.has(selectedCliTool);
  const showGatewayCard = GATEWAY_CAPABLE_CLI_TOOLS.has(selectedCliTool);
  const prependedProviders = useMemo<ProviderAccount[]>(() => {
    const entries: ProviderAccount[] = [];
    if (showGatewayCard) entries.push(buildGatewayProviderAccount());
    if (showOwnLoginCard) entries.push(OWN_LOGIN_PROVIDER);
    return entries;
  }, [showGatewayCard, showOwnLoginCard]);
  const { supportedProviders, onReorder } = useSortedSupportedProviders({
    providers: accounts,
    currentToolState,
    selectedCliTool,
    filterProviders,
    reorderProviders,
    prependedProviders,
    onReorderError: () => {
      message.error('排序保存失败，已恢复原顺序');
    },
  });

  // info 可用终端列表
  const [terminalsRes] = useGetAvailableTerminals();
  const terminals = useMemo(
    () => terminalsRes.data?.data?.terminals ?? [],
    [terminalsRes.data],
  );
  // info 启动 / 写配置 / 清配置请求句柄
  const [launchRes, launchTool] = useLaunchCodeCliTool();
  const [, writeConfig] = useWriteCodeCliConfig();
  const [, clearConfig] = useClearCodeCliConfig();

  // info OpenClaw gateway 控制器（状态轮询 + 启停 + 打开控制台）
  const openclawGateway = useOpenClawGatewayController();
  // info DeepSeek Harness 控制器（状态轮询 + 启停 + 系统浏览器打开 Web UI）
  const deepSeekHarness = useDeepSeekHarnessController({
    selectedCliTool,
    currentProviderId,
    currentProviderConfig,
  });
  // info 派生状态（activeMeta / 工具分类 / 网关与 own-login 判定 / 当前模型名）
  const {
    activeMeta,
    isProviderless,
    isOpenClawTool,
    isDeepSeekHarnessTool,
    isCurrentOwnLogin,
    isCurrentGateway,
    gatewayConfig,
    showSelectionHint,
    currentProviderModelName,
  } = useCliDerived({
    selectedCliTool,
    currentProviderId,
    currentProviderConfig,
    providerConfigs,
    accounts,
    resolveProviderMeta,
    openclawGateway,
  });

  // info 供应商摘要（Sidebar 展示 providerName / modelName）
  const providerSummaries = useProviderSummaries(configs, accounts, resolveProviderMeta);

  // info 配置编辑面板编辑中的供应商
  const [editingProvider, setEditingProvider] = useState<ProviderAccount | null>(null);
  // info 启动对话框可见
  const [launchOpen, setLaunchOpen] = useState(false);
  // info 网关配置面板可见（选底层供应商 + 模型）
  const [gatewayConfigOpen, setGatewayConfigOpen] = useState(false);
  // info 启用/停用操作中的 provider id
  const [togglingProviderId, setTogglingProviderId] = useState<string | null>(null);

  // info 启用/切换类操作（供应商切换、工具切换、启动入口）
  const {
    handleToggleCurrent,
    handleSelectTool,
    handleStart,
  } = useCliActions({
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
  });

  // info 配置提交类操作（参数面板提交 + 网关配置提交）
  const { handleConfigSubmit, handleGatewaySubmit } = useCliConfigSubmit({
    selectedCliTool,
    currentProviderId,
    editingProvider,
    upsertProviderConfig,
    writeConfig,
  });

  // info 安装/启动类操作（安装、升级、卸载、目录选择、启动工具、去登录）
  const {
    handleInstall,
    handleUpgrade,
    handleRemove,
    handleSelectFolder,
    handleLaunch,
    handleLogin,
  } = useCliLaunchActions({
    selectedCliTool,
    isDeepSeekHarnessTool,
    deepSeekHarnessStop: deepSeekHarness.onStop,
    activeMeta,
    directory,
    selectedTerminal,
    currentProviderId,
    currentProviderConfig,
    isCurrentOwnLogin,
    isCurrentGateway,
    gatewayConfig,
    setLaunchOpen,
    setDirectory,
    selectFolder,
    refreshConfigs,
    install,
    upgrade,
    remove,
    launchTool,
  });

  return {
    selectedCliTool,
    activeMeta,
    statuses,
    isProviderless,
    isOpenClawTool,
    showSelectionHint,
    currentProviderModelName,
    providerSummaries,
    installingTools,
    upgradingTools,
    currentInstallError,
    versionCard: buildVersionCard({
      isOpenClawTool,
      isDeepSeekHarnessTool,
      isProviderless,
      currentProviderId,
      currentProviderConfig,
      // info 未安装时启动类操作不可用（引导先安装）
      installed: statuses[selectedCliTool]?.installed ?? false,
      launchLoading: launchRes?.loading ?? false,
      openclawGateway,
      deepSeekHarness,
    }),
    supportedProviders,
    providerConfigs,
    currentProviderId,
    resolveProviderMeta,
    togglingProviderId,
    editingProvider,
    launchOpen,
    gatewayConfigOpen,
    terminals,
    directory,
    selectedTerminal,
    models,
    makeModelFilter,
    modelsLoading,
    handlers: {
      selectTool: handleSelectTool,
      install: handleInstall,
      upgrade: handleUpgrade,
      remove: handleRemove,
      // info OpenClaw 走 gateway 启停，DSH 走托管服务启停，其余按常规启动逻辑
      start: isOpenClawTool
        ? openclawGateway.start
        : isDeepSeekHarnessTool
          ? deepSeekHarness.onLaunch
          : handleStart,
      stop: isOpenClawTool
        ? openclawGateway.stop
        : isDeepSeekHarnessTool
          ? deepSeekHarness.onStop
          : () => undefined,
      // info DSH Web UI 打开入口（系统浏览器）
      openWebUi: isDeepSeekHarnessTool ? deepSeekHarness.onOpenWebUi : undefined,
      // info 配置入口：网关条目打开网关配置面板，其余打开参数配置面板
      configure: (provider: ProviderAccount) => {
        if (provider.id === CLI_API_GATEWAY_PROVIDER_ID) {
          setGatewayConfigOpen(true);
        } else {
          setEditingProvider(provider);
        }
      },
      toggleCurrent: handleToggleCurrent,
      reorder: onReorder,
      closeEditing: () => setEditingProvider(null),
      configSubmit: handleConfigSubmit,
      closeGatewayConfig: () => setGatewayConfigOpen(false),
      gatewaySubmit: handleGatewaySubmit,
      closeLaunch: () => setLaunchOpen(false),
      selectFolder: handleSelectFolder,
      selectTerminal: setTerminal,
      launch: handleLaunch,
      login: handleLogin,
    },
  };
}
