// info 编码 CLI 每工具视图模型（每个展开面板一份；数据读自核心层自动最新）
// info 平移改点：zustand → core.accounts；useCodeCli → core.writeConfig；message → useAntdStatic；删 selectTool
// info 拆分：版本状态派生 useToolVersionStatus；副作用编排 useToolPanelRuntime；本文件做派生与组装
import { useCallback, useMemo } from 'react';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
  CodeCli,
} from '../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../types/codeCli';
import { useI18n } from '../../i18n';
import type { CodeCliCore } from './useCodeCliCore';
import { deriveToolFlags, readToolState, resolveActiveMeta } from './panel/useCliPanelPure';
import { buildVersionCard } from './panel/versionCard';
import { useToolVersionStatus } from './panel/useToolVersionStatus';
import { useToolPanelRuntime } from './panel/useToolPanelRuntime';
import type { ToolPanelViewModelOptions, ToolViewModel } from './panel/toolViewModel.types';
import { useCliConnectionAudit } from './useCliConnectionAudit';
import { useCheckClaudeLogin } from './useCheckClaudeLogin';

/** 编码 CLI 每工具视图模型（入参核心层 + 工具 id） */
export function useToolPanelViewModel(
  core: CodeCliCore,
  { toolId, getContainer }: ToolPanelViewModelOptions,
): ToolViewModel {
  // info i18n 翻译函数（卸载阻断等可见文案）
  const { t } = useI18n();
  // info 核心层稳定成员解构（useCallback/useMemo 产物，引用稳定，供派生依赖使用）
  const { configs, accounts, statuses, installError, getDependents, resolveProviderMeta } = core;

  // info 工具状态（legacy '' sentinel 归一化后读取）
  const toolState = useMemo(() => readToolState(toolId, configs), [toolId, configs]);
  // info 当前启用 provider id
  const currentProviderId = toolState.current;
  // info 当前启用 provider 配置
  const currentProviderConfig = useMemo(
    () => (currentProviderId ? toolState.providers[currentProviderId] ?? null : null),
    [toolState, currentProviderId],
  );
  // info 工具分类标记（一次性派生全部布尔标记）
  const flags = useMemo(() => deriveToolFlags(toolId), [toolId]);
  // info 工具元信息（内置查表 / 自定义通用 meta）
  const activeMeta = useMemo(() => resolveActiveMeta(toolId), [toolId]);

  // info 版本状态（核心层基线 + 依赖者卸载阻断合并）与归属本工具的安装/升级错误
  const { versionStatus, currentInstallError } = useToolVersionStatus({
    toolId,
    statuses,
    installError,
    getDependents,
    t,
  });
  // info 当前启用模型展示名
  const currentProviderModelName = useMemo(() => {
    if (!currentProviderId || !currentProviderConfig?.modelId) return undefined;
    const provider = accounts.find((account) => account.id === currentProviderId);
    return provider ? resolveProviderMeta(provider, currentProviderConfig).modelName : undefined;
  }, [currentProviderId, currentProviderConfig, accounts, resolveProviderMeta]);

  // info 连接对账（磁盘配置 vs 面板所选）
  const { mismatch: connectionMismatch, refresh: mismatchRefresh } = useCliConnectionAudit(
    toolId,
    currentProviderId,
  );

  // info 副作用编排（供应商列表/弹窗态/操作 kit）
  const runtime = useToolPanelRuntime({
    toolId,
    flags,
    core,
    toolState,
    activeMeta,
    getContainer,
  });

  // info 列表是否含 own-login 虚拟条目（Claude 登录探测启用条件）
  const hasOwnLoginEntry = useMemo(
    () => runtime.supportedProviders.some((provider) => provider.id === CLI_OWN_LOGIN_PROVIDER_ID),
    [runtime.supportedProviders],
  );
  // info Claude own-login 登录探测（仅 claude-code 且列表含 own-login 条目时启用）
  const { loggedIn: claudeLoginStatus } = useCheckClaudeLogin(
    toolId === CodeCli.CLAUDE_CODE && hasOwnLoginEntry,
  );

  // info 版本卡行为开关（按工具分类派生；DSH/Hermes 托管服务与 OpenClaw 网关分支在卡内处理）
  const versionCard = useMemo(
    () =>
      buildVersionCard({
        isOpenClawTool: flags.isOpenClawTool,
        isDeepSeekHarnessTool: flags.isDeepSeekHarnessTool,
        isHermesTool: flags.isHermesTool,
        isProviderless: flags.isProviderless,
        currentProviderId,
        currentProviderConfig,
        installed: versionStatus.installed,
        launchLoading: runtime.launchRes?.loading ?? false,
        openclawGateway: core.gateway,
        deepSeekHarness: flags.isDeepSeekHarnessTool ? core.deepSeekHarness : undefined,
        hermesDashboard: flags.isHermesTool ? core.hermesDashboard : undefined,
      }),
    [flags, currentProviderId, currentProviderConfig, versionStatus, runtime.launchRes, core],
  );
  // info 配置入口：网关条目打开网关配置面板，其余打开参数配置面板
  const { setEditingProvider, setGatewayConfigOpen } = runtime;
  const handleConfigure = useCallback(
    (provider: ProviderAccount) => {
      if (provider.id === CLI_API_GATEWAY_PROVIDER_ID) {
        setGatewayConfigOpen(true);
      } else {
        setEditingProvider(provider);
      }
    },
    [setEditingProvider, setGatewayConfigOpen],
  );
  // info 启动/停止按工具类型分发到对应控制器或常规逻辑
  const startHandler = flags.isOpenClawTool
    ? core.gateway.start
    : flags.isDeepSeekHarnessTool
      ? core.deepSeekHarness.onLaunch
      : flags.isHermesTool
        ? core.hermesDashboard.onLaunch
        : runtime.startFallback;
  const stopHandler = flags.isOpenClawTool
    ? core.gateway.stop
    : flags.isDeepSeekHarnessTool
      ? core.deepSeekHarness.onStop
      : flags.isHermesTool
        ? core.hermesDashboard.onStop
        : async () => undefined;
  // info 打开 Web UI 按工具类型分发（DSH/Hermes 托管服务；其余无入口）
  const openWebUiHandler = flags.isDeepSeekHarnessTool
    ? core.deepSeekHarness.onOpenWebUi
    : flags.isHermesTool
      ? core.hermesDashboard.onOpenWebUi
      : undefined;

  return {
    activeMeta,
    versionStatus,
    versionCard,
    isProviderless: flags.isProviderless,
    currentProviderModelName,
    supportedProviders: runtime.supportedProviders,
    providerConfigs: toolState.providers,
    currentProviderId,
    resolveProviderMeta,
    togglingProviderId: runtime.togglingProviderId,
    editingProvider: runtime.editingProvider,
    editingProviderConfig: runtime.editingProviderConfig,
    gatewayConfigOpen: runtime.gatewayConfigOpen,
    launchOpen: runtime.launchOpen,
    launchModelId: runtime.launchModelId,
    launchModelOptions: runtime.launchModelOptions,
    onSelectLaunchModel: runtime.setLaunchModelId,
    // info 启动副指令草稿 + 修改回调（LaunchDialog 受控输入）
    launchParametersDraft: runtime.launchParametersDraft,
    onChangeLaunchParameters: runtime.setLaunchParametersDraft,
    connectionMismatch,
    mismatchRefresh,
    claudeLoginStatus,
    currentInstallError,
    models: core.models,
    makeModelFilter: core.makeModelFilter,
    modelsLoading: core.modelsLoading,
    terminals: core.terminals,
    directory: toolState.directory,
    selectedTerminal: toolState.terminal,
    handlers: {
      install: runtime.install,
      upgrade: runtime.upgrade,
      remove: runtime.remove,
      start: startHandler,
      stop: stopHandler,
      openWebUi: openWebUiHandler,
      configure: handleConfigure,
      toggleCurrent: runtime.toggleCurrent,
      reorder: runtime.onReorder,
      login: runtime.login,
      closeEditing: runtime.closeEditing,
      configSubmit: runtime.configSubmit,
      closeGatewayConfig: runtime.closeGatewayConfig,
      gatewaySubmit: runtime.gatewaySubmit,
      closeLaunch: runtime.closeLaunch,
      selectFolder: runtime.selectFolder,
      selectTerminal: runtime.selectTerminal,
      launch: runtime.launch,
    },
  };
}
