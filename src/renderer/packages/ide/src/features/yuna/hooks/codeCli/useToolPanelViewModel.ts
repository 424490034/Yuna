// info 编码 CLI 每工具视图模型（每个展开面板一份；只订阅本工具切片）
// info 数据来自按域 store：全局网关/配置刷新不会带动其他工具面板重渲染
import { useCallback, useMemo } from 'react';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
  CodeCli,
} from '../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../types/codeCli';
import { useI18n } from '../../i18n';
import { deriveToolFlags, readToolState, resolveActiveMeta } from './panel/useCliPanelPure';
import { buildVersionCard } from './panel/versionCard';
import { useToolVersionStatus } from './panel/useToolVersionStatus';
import { useToolPanelRuntime } from './panel/useToolPanelRuntime';
import type { ToolPanelViewModelOptions, ToolViewModel } from './panel/toolViewModel.types';
import { useCliConnectionAudit } from './useCliConnectionAudit';
import { useCheckClaudeLogin } from './useCheckClaudeLogin';
import {
  useCodeCliAccounts,
  useCodeCliActions,
  useCodeCliDsh,
  useCodeCliGateway,
  useCodeCliHermes,
  useCodeCliMeta,
  useCodeCliToolBusy,
  useCodeCliToolConfig,
  useCodeCliToolInstallError,
  useCodeCliToolStatus,
} from './store/codeCliStoreHooks';

/** 编码 CLI 每工具视图模型 */
export function useToolPanelViewModel(
  toolId: string,
  { getContainer }: ToolPanelViewModelOptions,
): ToolViewModel {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info store 稳定操作集
  const actions = useCodeCliActions();
  // info 本工具原始配置（legacy 空串 modelId 归一化后使用）
  const rawToolState = useCodeCliToolConfig(toolId);
  const toolState = useMemo(
    () => readToolState(toolId, { [toolId]: rawToolState }),
    [toolId, rawToolState],
  );
  // info 本工具版本状态 / 安装错误 / 忙态
  const status = useCodeCliToolStatus(toolId);
  const installError = useCodeCliToolInstallError(toolId);
  const busy = useCodeCliToolBusy(toolId);
  // info 全局切片（账户 / 元信息）
  const accounts = useCodeCliAccounts();
  const meta = useCodeCliMeta();
  // info 当前启用 provider
  const currentProviderId = toolState.current;
  const currentProviderConfig = useMemo(
    () => (currentProviderId ? toolState.providers[currentProviderId] ?? null : null),
    [toolState, currentProviderId],
  );
  // info 工具分类标记 / 元信息
  const flags = useMemo(() => deriveToolFlags(toolId), [toolId]);
  const activeMeta = useMemo(() => resolveActiveMeta(toolId), [toolId]);
  // info 仅订阅本工具相关控制器切片（其余返回恒定空切片）
  const gateway = useCodeCliGateway(flags.isOpenClawTool);
  const dsh = useCodeCliDsh(flags.isDeepSeekHarnessTool);
  const hermes = useCodeCliHermes(flags.isHermesTool);

  // info 版本状态（含依赖者卸载阻断）
  const { versionStatus, currentInstallError } = useToolVersionStatus({
    toolId,
    status,
    installError,
    getDependents: actions.getDependents,
    t,
  });
  // info 当前启用模型展示名
  const currentProviderModelName = useMemo(() => {
    if (!currentProviderId || !currentProviderConfig?.modelId) return undefined;
    const provider = accounts.find((account) => account.id === currentProviderId);
    return provider
      ? meta.resolveProviderMeta(provider, currentProviderConfig).modelName
      : undefined;
  }, [currentProviderId, currentProviderConfig, accounts, meta]);
  // info 连接对账
  const { mismatch: connectionMismatch, refresh: mismatchRefresh } = useCliConnectionAudit(
    toolId,
    currentProviderId,
  );
  // info 副作用编排
  const runtime = useToolPanelRuntime({
    toolId,
    flags,
    toolState,
    activeMeta,
    getContainer,
    accounts,
    filterProviders: meta.filterProviders,
    writeConfig: actions.writeConfig,
    refreshConfigs: actions.refreshConfigs,
    install: actions.install,
    upgrade: actions.upgrade,
    remove: actions.remove,
    deepSeekHarnessStop: actions.dshStop,
    hermesDashboardStop: actions.hermesStop,
  });
  // info own-login 登录探测
  const hasOwnLoginEntry = useMemo(
    () => runtime.supportedProviders.some((provider) => provider.id === CLI_OWN_LOGIN_PROVIDER_ID),
    [runtime.supportedProviders],
  );
  const { loggedIn: claudeLoginStatus } = useCheckClaudeLogin(
    toolId === CodeCli.CLAUDE_CODE && hasOwnLoginEntry,
  );
  // info 版本卡行为开关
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
        openclawGateway: {
          isRunning: gateway.isRunning,
          busy: gateway.busy,
          openDashboard: gateway.openDashboard,
        },
        deepSeekHarness: flags.isDeepSeekHarnessTool ? dsh : undefined,
        hermesDashboard: flags.isHermesTool ? hermes : undefined,
      }),
    [
      flags,
      currentProviderId,
      currentProviderConfig,
      versionStatus,
      runtime.launchRes,
      gateway,
      dsh,
      hermes,
    ],
  );
  // info 配置入口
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
  // info 启停分发
  const startHandler = flags.isOpenClawTool
    ? actions.gatewayStart
    : flags.isDeepSeekHarnessTool
      ? actions.dshLaunch
      : flags.isHermesTool
        ? actions.hermesLaunch
        : runtime.startFallback;
  const stopHandler = flags.isOpenClawTool
    ? actions.gatewayStop
    : flags.isDeepSeekHarnessTool
      ? actions.dshStop
      : flags.isHermesTool
        ? actions.hermesStop
        : async () => undefined;
  // info Web UI 入口
  const openWebUiHandler = flags.isDeepSeekHarnessTool
    ? actions.dshOpenWebUi
    : flags.isHermesTool
      ? actions.hermesOpenWebUi
      : undefined;
  // info ACP 开关切换
  const onToggleAcp = useCallback(
    (next: boolean) =>
      actions.writeConfig(toolId, (prev) => ({ ...prev, acpEnabled: next })),
    [actions, toolId],
  );

  return {
    activeMeta,
    versionStatus,
    versionCard,
    isInstalling: busy.installing,
    isUpgrading: busy.upgrading,
    acpEnabled: toolState.acpEnabled === true,
    onToggleAcp,
    isProviderless: flags.isProviderless,
    currentProviderModelName,
    supportedProviders: runtime.supportedProviders,
    providerConfigs: toolState.providers,
    currentProviderId,
    resolveProviderMeta: meta.resolveProviderMeta,
    togglingProviderId: runtime.togglingProviderId,
    editingProvider: runtime.editingProvider,
    editingProviderConfig: runtime.editingProvider
      ? toolState.providers[runtime.editingProvider.id]
      : undefined,
    gatewayConfigOpen: runtime.gatewayConfigOpen,
    launchOpen: runtime.launchOpen,
    launchModelId: runtime.launchModelId,
    launchModelOptions: runtime.launchModelOptions,
    onSelectLaunchModel: runtime.setLaunchModelId,
    connectionMismatch,
    mismatchRefresh,
    claudeLoginStatus,
    currentInstallError,
    models: meta.models,
    makeModelFilter: meta.makeModelFilter,
    modelsLoading: meta.modelsLoading,
    terminals: meta.terminals,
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
