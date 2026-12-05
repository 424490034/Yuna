// info 编码 CLI 面板副作用编排（写状态 + 供应商排序 + 弹窗 open 态 + 操作 kit）
// info 依赖改为显式传入的 store 稳定操作，避免整块 core 对象传递导致的重渲染
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
} from '../../../../../../../../../shared/types/codeCli';
import type { CodeCliToolState } from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../types/codeCli';
import {
  OWN_LOGIN_PROVIDER,
  buildGatewayProviderAccount,
} from '../../../components/settings/codeCli/cliVirtualProviders';
import { useI18n } from '../../../i18n';
import { useAntdStatic } from '../../../components/settings/codeCli/useAntdStatic';
import {
  useClearCodeCliConfig,
  useLaunchCodeCliTool,
  useWriteCodeCliConfigFile,
} from '../../../apis/codeCli';
import type { CodeToolMeta } from '../types';
import { useSortedSupportedProviders } from '../useSortedSupportedProviders';
import type { ToolFlags } from './useCliPanelPure';
import { useCliActions } from './useCliActions';
import { useCliConfigSubmit } from './useCliConfigSubmit';
import { useCliInstallActions } from './useCliInstallActions';
import { useCliLaunchActions } from './useCliLaunchActions';
import { useCliWriteState } from './useCliWriteState';
import { useLaunchDialogState } from './useLaunchDialogState';

// info 面板副作用编排依赖
export interface UseToolPanelRuntimeDeps {
  // info 目标工具 id
  toolId: string;
  // info 工具分类标记
  flags: ToolFlags;
  // info 当前工具状态
  toolState: CodeCliToolState;
  // info 当前工具元信息
  activeMeta: CodeToolMeta;
  // info 弹窗挂载容器获取函数
  getContainer?: () => HTMLElement | null;
  // info 供应商账户
  accounts: ProviderAccount[];
  // info 按工具协议过滤供应商
  filterProviders: (toolId: string, candidate: ProviderAccount[]) => ProviderAccount[];
  // info 写单工具配置
  writeConfig: (
    toolId: string,
    patch: (prev: CodeCliToolState) => CodeCliToolState,
  ) => Promise<void>;
  // info 拉全量配置
  refreshConfigs: () => Promise<void>;
  // info 安装工具
  install: (toolId: string) => Promise<void>;
  // info 升级工具
  upgrade: (toolId: string, targetVersion?: string) => Promise<void>;
  // info 卸载工具
  remove: (toolId: string) => Promise<boolean>;
  // info 停止 DSH
  deepSeekHarnessStop: () => Promise<boolean>;
  // info 停止 Hermes
  hermesDashboardStop: () => Promise<boolean>;
}

// info 面板副作用编排 hook
export function useToolPanelRuntime({
  toolId,
  flags,
  toolState,
  activeMeta,
  getContainer,
  accounts,
  filterProviders,
  writeConfig,
  refreshConfigs,
  install,
  upgrade,
  remove,
  deepSeekHarnessStop,
  hermesDashboardStop,
}: UseToolPanelRuntimeDeps) {
  // info 当前启用 provider
  const currentProviderId = toolState.current;
  const currentProviderConfig = useMemo(
    () => (currentProviderId ? toolState.providers[currentProviderId] ?? null : null),
    [toolState, currentProviderId],
  );
  // info 上下文化 message 句柄
  const { message } = useAntdStatic();
  // info i18n
  const { t } = useI18n();
  // info message 以 ref 持有
  const messageRef = useRef(message);
  messageRef.current = message;

  // info 单工具状态写入动作集
  const { writeToolState, upsertProviderConfig, setCurrentProvider, setTerminal, reorderProviders } =
    useCliWriteState({ toolId, writeConfig });
  // info 协议过滤（绑定本工具）
  const boundFilterProviders = useCallback(
    (providers: ProviderAccount[]) => filterProviders(toolId, providers),
    [filterProviders, toolId],
  );
  // info 虚拟条目
  const prependedProviders = useMemo<ProviderAccount[]>(() => {
    const entries: ProviderAccount[] = [];
    if (flags.showGatewayCard) entries.push(buildGatewayProviderAccount());
    if (flags.showOwnLoginCard) entries.push(OWN_LOGIN_PROVIDER);
    return entries;
  }, [flags.showGatewayCard, flags.showOwnLoginCard]);
  // info 过滤 + 排序供应商
  const { supportedProviders, onReorder } = useSortedSupportedProviders({
    providers: accounts,
    currentToolState: toolState,
    selectedCliTool: toolId,
    filterProviders: boundFilterProviders,
    reorderProviders,
    onReorderError: () => {
      messageRef.current.error(t('settings.codeCli.panel.reorderFailedRestored'));
    },
    prependedProviders,
  });
  // info 弹窗 open 态与启动模型选项
  const {
    editingProvider,
    setEditingProvider,
    launchOpen,
    setLaunchOpen,
    launchModelId,
    setLaunchModelId,
    gatewayConfigOpen,
    setGatewayConfigOpen,
    launchModelOptions,
  } = useLaunchDialogState({
    accounts,
    currentProviderId,
    currentProviderModelId: currentProviderConfig?.modelId,
  });
  // info 启用/停用操作中的 provider id
  const [togglingProviderId, setTogglingProviderId] = useState<string | null>(null);
  // info 文件写入/清配置句柄
  const [, writeConfigFile] = useWriteCodeCliConfigFile();
  const [, clearConfigFile] = useClearCodeCliConfig();
  // info 启用/切换类操作
  const actions = useCliActions({
    toolId,
    isDeepSeekHarnessTool: flags.isDeepSeekHarnessTool,
    currentProviderId,
    providerConfigs: toolState.providers,
    accounts,
    currentProviderConfig,
    isProviderless: flags.isProviderless,
    isCurrentGateway: currentProviderId === CLI_API_GATEWAY_PROVIDER_ID,
    setTogglingProviderId,
    setCurrentProvider,
    setEditingProvider,
    setGatewayConfigOpen,
    setLaunchOpen,
    writeConfigFile,
    clearConfigFile,
  });
  // info 配置提交类操作
  const { handleConfigSubmit, handleGatewaySubmit } = useCliConfigSubmit({
    toolId,
    currentProviderId,
    editingProvider,
    upsertProviderConfig,
    writeConfigFile,
  });
  // info 启动请求句柄与启动/登录/目录类操作
  const [launchRes, launchTool] = useLaunchCodeCliTool();
  const launchKit = useCliLaunchActions({
    toolId,
    activeMeta,
    directory: toolState.directory,
    selectedTerminal: toolState.terminal,
    currentProviderId,
    currentProviderConfig,
    launchModelId,
    upsertProviderConfig,
    isCurrentOwnLogin: currentProviderId === CLI_OWN_LOGIN_PROVIDER_ID,
    isCurrentGateway: currentProviderId === CLI_API_GATEWAY_PROVIDER_ID,
    gatewayConfig: currentProviderId ? toolState.providers[currentProviderId] : undefined,
    setLaunchOpen,
    refreshConfigs,
    launchTool,
    writeToolState,
  });
  // info 安装/升级/卸载类操作
  const installKit = useCliInstallActions({
    toolId,
    isDeepSeekHarnessTool: flags.isDeepSeekHarnessTool,
    deepSeekHarnessStop,
    isHermesTool: flags.isHermesTool,
    hermesDashboardStop,
    activeMeta,
    refreshConfigs,
    install,
    upgrade,
    remove,
    getContainer,
  });
  // info 关闭弹层
  const closeEditing = useCallback(() => setEditingProvider(null), [setEditingProvider]);
  const closeGatewayConfig = useCallback(() => setGatewayConfigOpen(false), [setGatewayConfigOpen]);
  const closeLaunch = useCallback(() => setLaunchOpen(false), [setLaunchOpen]);

  return {
    supportedProviders,
    onReorder,
    togglingProviderId,
    editingProvider,
    editingProviderConfig: editingProvider ? toolState.providers[editingProvider.id] : undefined,
    gatewayConfigOpen,
    setGatewayConfigOpen,
    launchOpen,
    setLaunchOpen,
    launchModelId,
    launchModelOptions,
    setLaunchModelId,
    launchRes,
    setEditingProvider,
    startFallback: actions.handleStart,
    toggleCurrent: actions.handleToggleCurrent,
    configSubmit: handleConfigSubmit,
    gatewaySubmit: handleGatewaySubmit,
    install: installKit.handleInstall,
    upgrade: installKit.handleUpgrade,
    remove: installKit.handleRemove,
    login: launchKit.handleLogin,
    launch: launchKit.handleLaunch,
    selectFolder: launchKit.handleSelectFolder,
    selectTerminal: setTerminal,
    closeEditing,
    closeGatewayConfig,
    closeLaunch,
  };
}
