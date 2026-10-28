// info 编码 CLI 面板（纯组装：读取状态 + 渲染 Sidebar/ContentPanel/配置编辑/启动对话框/网关配置）
// info 编码 CLI 设置面板（工具侧栏 + 内容面板组装，业务逻辑收敛在 useCliPanel hook）
import { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
} from '../../../../../../shared/types/codeCli';
import { useCliPanel } from './hooks/useCliPanel';
import { useCliConnectionAudit } from './hooks/useCliConnectionAudit';
import { useCheckClaudeLogin } from './hooks/useCheckClaudeLogin';
import { CodeCliContentPanel } from './components/CodeCliContentPanel';
import { CodeCliSidebar } from './components/CodeCliSidebar';
import { ConfigEditPanel } from './components/ConfigEditPanel';
import { GatewayConfigModal } from './components/GatewayConfigModal';
import { LaunchDialog } from './components/LaunchDialog';

// info 面板容器（左侧 Sidebar + 右侧 ContentPanel，独立页面下撑满视口）
const PanelWrapper = styled.div`
  display: flex;
  flex: 1;
  min-height: 0;
  border: 1px solid ${Color.BorderColorTwo};
  border-radius: 12px;
  overflow: hidden;
  background: ${Color.WhiteBg};
`;

/** 编码 CLI 面板 */
export function CodeCliPanel() {
  // info 面板业务状态与操作句柄
  const {
    selectedCliTool,
    activeMeta,
    statuses,
    isProviderless,
    currentProviderModelName,
    providerSummaries,
    installingTools,
    upgradingTools,
    currentInstallError,
    versionCard,
    supportedProviders,
    providerConfigs,
    currentProviderId,
    resolveProviderMeta,
    togglingProviderId,
    editingProvider,
    launchOpen,
    launchModelId,
    launchModelOptions,
    setLaunchModelId,
    launchParametersDraft,
    setLaunchParametersDraft,
    gatewayConfigOpen,
    terminals,
    directory,
    selectedTerminal,
    pinnedTools,
    models,
    makeModelFilter,
    modelsLoading,
    modelSourceError,
    refreshModelSource,
    sidebarTools,
    onCustomToolsChanged,
    handlers,
  } = useCliPanel();

  // info 连接对账（磁盘配置 vs 面板所选，不一致驱动顶部警示条）
  const { mismatch: connectionMismatch, refresh: auditRefresh } =
    useCliConnectionAudit(selectedCliTool, currentProviderId);

  // info Claude own-login 登录探测（仅 claude-code 工具且列表含 own-login 条目时启用）
  const hasOwnLoginEntry = useMemo(
    () =>
      supportedProviders.some(
        (provider) => provider.id === CLI_OWN_LOGIN_PROVIDER_ID,
      ),
    [supportedProviders],
  );
  const { loggedIn: claudeLoginStatus } = useCheckClaudeLogin(
    selectedCliTool === 'claude-code' && hasOwnLoginEntry,
  );

  // info 配置保存成功后立即重对账（警示条即时同步，无需切换工具触发）
  const handleConfigSaved = useCallback(
    async (...args: Parameters<typeof handlers.configSubmit>) => {
      await handlers.configSubmit(...args);
      auditRefresh();
    },
    [handlers, auditRefresh],
  );
  // info 网关配置保存成功后立即重对账
  const handleGatewaySaved = useCallback(
    async (...args: Parameters<typeof handlers.gatewaySubmit>) => {
      await handlers.gatewaySubmit(...args);
      auditRefresh();
    },
    [handlers, auditRefresh],
  );

  // info 网关候选底层供应商（排除 own-login / 网关虚拟条目）
  const gatewayProviders = useMemo(
    () =>
      supportedProviders.filter(
        (provider) =>
          provider.id !== CLI_OWN_LOGIN_PROVIDER_ID &&
          provider.id !== CLI_API_GATEWAY_PROVIDER_ID,
      ),
    [supportedProviders],
  );

  return (
    <PanelWrapper>
      <CodeCliSidebar
        tools={sidebarTools}
        selectedCliTool={selectedCliTool}
        onSelectTool={handlers.selectTool}
        pinnedTools={pinnedTools}
        onTogglePin={handlers.togglePin}
        statuses={statuses}
        installingTools={installingTools}
        upgradingTools={upgradingTools}
        providerSummaries={providerSummaries}
      />
      <CodeCliContentPanel
        selectedCliTool={selectedCliTool}
        activeMeta={
          activeMeta ?? {
            id: selectedCliTool,
            label: selectedCliTool,
            icon: null,
          }
        }
        versionStatus={
          statuses[selectedCliTool] ?? {
            installed: false,
            current: null,
            latest: null,
            canUpgrade: false,
          }
        }
        versionCard={versionCard}
        installingTools={installingTools}
        upgradingTools={upgradingTools}
        installError={currentInstallError}
        providerState={{ providerless: isProviderless }}
        supportedProviders={supportedProviders}
        providerConfigs={providerConfigs}
        currentProviderId={currentProviderId}
        currentProviderModelName={currentProviderModelName}
        resolveProviderMeta={resolveProviderMeta}
        onInstall={handlers.install}
        onUpgrade={handlers.upgrade}
        onRemove={handlers.remove}
        onLaunch={handlers.start}
        onStop={handlers.stop}
        onConfigure={handlers.configure}
        onToggleCurrent={handlers.toggleCurrent}
        onReorder={handlers.reorder}
        togglingProviderId={togglingProviderId}
        connectionMismatch={connectionMismatch}
        claudeLoginStatus={claudeLoginStatus}
        onLogin={handlers.login}
        onCustomToolsChanged={onCustomToolsChanged}
        providerSourceLoading={modelsLoading}
        providerSourceError={modelSourceError}
        onRetryProviderSource={refreshModelSource}
      />
      <ConfigEditPanel
        open={!!editingProvider}
        onClose={handlers.closeEditing}
        toolName={activeMeta?.label ?? selectedCliTool}
        cliTool={selectedCliTool}
        provider={editingProvider}
        providerConfig={
          editingProvider ? providerConfigs[editingProvider.id] : undefined
        }
        models={models}
        modelFilter={makeModelFilter}
        isModelsLoading={modelsLoading}
        onSubmit={handleConfigSaved}
        // info foreign 模式：编辑的是当前供应商且磁盘配置与面板不一致时锁定工具参数
        foreignLocked={
          !!connectionMismatch && editingProvider?.id === currentProviderId
        }
      />
      <GatewayConfigModal
        open={gatewayConfigOpen}
        onClose={handlers.closeGatewayConfig}
        toolName={activeMeta?.label ?? selectedCliTool}
        providers={gatewayProviders}
        providerConfig={providerConfigs[CLI_API_GATEWAY_PROVIDER_ID]}
        models={models}
        modelFilter={makeModelFilter}
        isModelsLoading={modelsLoading}
        onSubmit={handleGatewaySaved}
      />
      <LaunchDialog
        open={launchOpen}
        onClose={handlers.closeLaunch}
        toolName={activeMeta?.label ?? selectedCliTool}
        directory={directory}
        terminals={terminals}
        selectedTerminal={selectedTerminal}
        onSelectFolder={handlers.selectFolder}
        onSelectTerminal={handlers.selectTerminal}
        onLaunch={handlers.launch}
        launching={versionCard.launching}
        // info 启动模型多选（Provider 配置的主模型 + 备用模型），未选时使用配置默认
        models={launchModelOptions}
        selectedModelId={launchModelId}
        onSelectModel={setLaunchModelId}
        // info 未安装时禁用启动（引导先安装）
        installed={statuses[selectedCliTool]?.installed}
        parameters={launchParametersDraft}
        onChangeParameters={setLaunchParametersDraft}
      />
    </PanelWrapper>
  );
}
