// info 编码 CLI 面板弹窗簇（配置编辑 / 网关配置 / 启动 / 安装错误详情；全部挂载面板根容器）
// info 保存成功后立即重对账（连接警示条即时同步，与旧蓝本行为一致）
import { useCallback, useMemo } from 'react';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
} from '../../../../../../../../../shared/types/codeCli';
import type {
  ConfigSubmitInput,
  GatewaySubmitInput,
  ToolViewModel,
} from '../../../hooks/codeCli/panel/toolViewModel.types';
import { ConfigEditDialog } from './dialogs/ConfigEditDialog';
import { GatewayConfigDialog } from './dialogs/GatewayConfigDialog';
import { useRunningGatewaysForTool } from './useRunningGatewaysForTool';
import { LaunchDialog } from './dialogs/LaunchDialog';
import { BinaryInstallErrorDialog } from './dialogs/BinaryInstallErrorDialog';

// info 面板弹窗簇组件 Props
export interface CodeCliPanelDialogsProps {
  // info 当前工具视图模型（弹窗 open 态与提交回调来源）
  vm: ToolViewModel;
  // info 弹窗挂载容器（面板根元素，未就绪时走 antd 默认）
  containerEl: HTMLElement | null;
  // info 是否展示安装错误详情（版本卡错误行触发）
  showError: boolean;
  // info 关闭安装错误详情
  onCloseError: () => void;
}

/** 编码 CLI 面板弹窗簇组件 */
export function CodeCliPanelDialogs({ vm, containerEl, showError, onCloseError }: CodeCliPanelDialogsProps) {
  // info 运行中且协议兼容的已配置网关（弹窗打开时拉取）
  const { gateways, loading: gatewaysLoading } = useRunningGatewaysForTool(
    vm.activeMeta.id,
    vm.gatewayConfigOpen,
  );
  // info 网关候选底层供应商（剔除 own-login / 网关虚拟条目）
  const gatewayProviders = useMemo(
    () =>
      vm.supportedProviders.filter(
        (provider) =>
          provider.id !== CLI_OWN_LOGIN_PROVIDER_ID &&
          provider.id !== CLI_API_GATEWAY_PROVIDER_ID,
      ),
    [vm.supportedProviders],
  );
  // info 配置保存（提交后立即重对账）
  const handleConfigSaved = useCallback(
    async (input: ConfigSubmitInput) => {
      await vm.handlers.configSubmit(input);
      vm.mismatchRefresh();
    },
    [vm],
  );
  // info 网关配置保存（提交后立即重对账）
  const handleGatewaySaved = useCallback(
    async (input: GatewaySubmitInput) => {
      await vm.handlers.gatewaySubmit(input);
      vm.mismatchRefresh();
    },
    [vm],
  );
  // info 启动对话框模型选择（写入本次启动模型）
  const handleSelectLaunchModel = useCallback(
    (modelId: string) => vm.onSelectLaunchModel(modelId),
    [vm],
  );
  // info 安装/升级失败详情（仅内存态错误展示；展示时机与版本卡错误行一致）
  const installErrorDetail =
    showError && vm.currentInstallError
      ? {
          name: vm.activeMeta.label,
          message: vm.currentInstallError,
          action: 'install' as const,
        }
      : null;
  // info 关闭错误详情（对话框开态回调收敛为关闭动作）
  const handleErrorOpenChange = useCallback(
    (open: boolean) => {
      if (!open) onCloseError();
    },
    [onCloseError],
  );

  return (
    <>
      <ConfigEditDialog
        open={!!vm.editingProvider}
        onClose={vm.handlers.closeEditing}
        toolName={vm.activeMeta.label}
        cliTool={vm.activeMeta.id}
        provider={vm.editingProvider}
        providerConfig={vm.editingProviderConfig}
        models={vm.models}
        modelFilter={vm.makeModelFilter}
        isModelsLoading={vm.modelsLoading}
        onSubmit={handleConfigSaved}
        // info foreign 模式：编辑的是当前供应商且磁盘配置与面板不一致时锁定工具参数
        foreignLocked={
          !!vm.connectionMismatch && vm.editingProvider?.id === vm.currentProviderId
        }
        containerEl={containerEl}
      />
      <GatewayConfigDialog
        open={vm.gatewayConfigOpen}
        onClose={vm.handlers.closeGatewayConfig}
        toolName={vm.activeMeta.label}
        providers={gatewayProviders}
        providerConfig={vm.providerConfigs[CLI_API_GATEWAY_PROVIDER_ID]}
        models={vm.models}
        modelFilter={vm.makeModelFilter}
        isModelsLoading={vm.modelsLoading}
        gateways={gateways}
        gatewaysLoading={gatewaysLoading}
        onSubmit={handleGatewaySaved}
        containerEl={containerEl}
      />
      <LaunchDialog
        open={vm.launchOpen}
        onClose={vm.handlers.closeLaunch}
        toolName={vm.activeMeta.label}
        directory={vm.directory}
        terminals={vm.terminals}
        selectedTerminal={vm.selectedTerminal}
        models={vm.launchModelOptions}
        selectedModelId={vm.launchModelId}
        onSelectModel={handleSelectLaunchModel}
        onSelectFolder={vm.handlers.selectFolder}
        onSelectTerminal={vm.handlers.selectTerminal}
        onLaunch={vm.handlers.launch}
        launching={vm.versionCard.launching}
        installed={vm.versionStatus.installed}
        containerEl={containerEl}
      />
      <BinaryInstallErrorDialog
        error={installErrorDetail}
        onOpenChange={handleErrorOpenChange}
        containerEl={containerEl}
      />
    </>
  );
}
