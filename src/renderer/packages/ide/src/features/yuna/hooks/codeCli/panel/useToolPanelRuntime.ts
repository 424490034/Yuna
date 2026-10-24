// info 编码 CLI 面板副作用编排（写状态 + 供应商排序 + 弹窗 open 态 + 四组操作 kit）
// info 从视图模型拆分保证单文件行数达标；弹窗仅持有 open 态，渲染由 Task 9/10 产出组件、Task 11 接线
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
import type { CodeCliCore } from '../useCodeCliCore';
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
  // info 目标工具 id（视图模型绑定）
  toolId: string;
  // info 工具分类标记集合
  flags: ToolFlags;
  // info 核心层单例（配置写入/供应商快照/安装操作/控制器）
  core: CodeCliCore;
  // info 当前工具状态（legacy 空串 modelId 已归一化）
  toolState: CodeCliToolState;
  // info 当前工具元信息（启动/安装操作展示）
  activeMeta: CodeToolMeta;
  // info 弹窗挂载容器获取函数（卸载确认弹窗 getContainer 预留）
  getContainer?: () => HTMLElement | null;
}

// info 面板副作用编排 hook（每个展开面板各持一份）
export function useToolPanelRuntime({
  toolId,
  flags,
  core,
  toolState,
  activeMeta,
  getContainer,
}: UseToolPanelRuntimeDeps) {
  // info 核心层稳定成员解构（useCallback/useMemo 产物，引用稳定，供回调依赖使用）
  const { accounts, filterProviders, writeConfig, refreshConfigs, install, upgrade, remove } = core;
  // info 当前启用 provider id
  const currentProviderId = toolState.current;
  // info 当前启用 provider 配置
  const currentProviderConfig = useMemo(
    () => (currentProviderId ? toolState.providers[currentProviderId] ?? null : null),
    [toolState, currentProviderId],
  );
  // info 上下文化 message 句柄（排序回滚提示）
  const { message } = useAntdStatic();
  // info i18n 翻译函数（排序回滚提示国际化）
  const { t } = useI18n();
  // info message 以 ref 持有，避免回调依赖随渲染重建
  const messageRef = useRef(message);
  messageRef.current = message;

  // info 单工具状态写入动作集（upsert/当前项/终端/排序）
  const { writeToolState, upsertProviderConfig, setCurrentProvider, setTerminal, reorderProviders } =
    useCliWriteState({ toolId, writeConfig });

  // info 协议过滤（绑定本工具 toolId）
  const boundFilterProviders = useCallback(
    (providers: ProviderAccount[]) => filterProviders(toolId, providers),
    [filterProviders, toolId],
  );
  // info 虚拟条目（own-login / 本地网关）置于列表前部
  const prependedProviders = useMemo<ProviderAccount[]>(() => {
    const entries: ProviderAccount[] = [];
    if (flags.showGatewayCard) entries.push(buildGatewayProviderAccount());
    if (flags.showOwnLoginCard) entries.push(OWN_LOGIN_PROVIDER);
    return entries;
  }, [flags.showGatewayCard, flags.showOwnLoginCard]);
  // info 过滤 + sortIndex 排序供应商（拖拽乐观排序，持久化失败回滚）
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

  // info 面板弹窗 open 态与启动模型选项（弹窗渲染由 Task 11 接线）
  const {
    editingProvider,
    setEditingProvider,
    launchOpen,
    setLaunchOpen,
    launchModelId,
    setLaunchModelId,
    launchParametersDraft,
    setLaunchParametersDraft,
    gatewayConfigOpen,
    setGatewayConfigOpen,
    launchModelOptions,
  } = useLaunchDialogState({
    accounts,
    currentProviderId,
    currentProviderModelId: currentProviderConfig?.modelId,
    persistedParameters: toolState.parameters,
  });
  // info 启用/停用操作中的 provider id
  const [togglingProviderId, setTogglingProviderId] = useState<string | null>(null);

  // info 写配置文件/清配置请求句柄（文件写入语义，与 store 写分离）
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
    launchParameters: toolState.parameters,
    launchParametersDraft,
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
    deepSeekHarnessStop: core.deepSeekHarness.onStop,
    isHermesTool: flags.isHermesTool,
    hermesDashboardStop: core.hermesDashboard.onStop,
    activeMeta,
    refreshConfigs,
    install,
    upgrade,
    remove,
    getContainer,
  });

  // info 关闭配置编辑面板
  const closeEditing = useCallback(() => setEditingProvider(null), [setEditingProvider]);
  // info 关闭网关配置面板
  const closeGatewayConfig = useCallback(() => setGatewayConfigOpen(false), [setGatewayConfigOpen]);
  // info 关闭启动对话框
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
    launchParametersDraft,
    setLaunchParametersDraft,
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
