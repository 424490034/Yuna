// info 编码 CLI 面板安装/启动类操作（安装、升级、卸载、目录选择、启动工具）

import { useCallback } from 'react';
import { message } from 'antd';
import {
  CLI_OWN_LOGIN_PROVIDER_ID,
  CodeCli,
  CliProviderConfig,
} from '../../../../../../../../shared/types/codeCli';
import { isSafeLaunchParameters } from '../../../../../../../../shared/utils/launchParameters';
import { useLaunchCodeCliTool } from '../../../../../../apis/aiRuntime/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../shared/data/presets/codeCliTools';
import type { CodeToolMeta } from '../../types';
import { confirm } from '../../../../../../components/confirm';
import { useWindowWrapperConfigContext } from '../../../../../../providers/windowWrapperConfig';
import { stripModelPrefix } from './utils';

// info 启动请求函数类型（useLaunchCodeCliTool 返回的触发函数）
type LaunchToolFn = ReturnType<typeof useLaunchCodeCliTool>[1];

// info 安装/启动类操作依赖集合
interface UseCliLaunchActionsDeps {
  selectedCliTool: string;
  // info 是否 DSH 工具（卸载前先停止托管服务）
  isDeepSeekHarnessTool: boolean;
  // info DSH 停止回调（返回是否停止成功；失败则中止卸载）
  deepSeekHarnessStop: () => Promise<boolean>;
  // info 是否 Hermes 工具（卸载前先停止 Dashboard 服务）
  isHermesTool: boolean;
  // info Hermes 停止回调（返回是否停止成功；失败则中止卸载）
  hermesDashboardStop: () => Promise<boolean>;
  activeMeta: CodeToolMeta | undefined;
  directory: string | undefined;
  selectedTerminal: string | undefined;
  currentProviderId: string | null;
  currentProviderConfig: CliProviderConfig | null;
  // info 启动对话框本次选择的模型 id（完整 provider/model 格式；null 使用配置默认）
  launchModelId: string | null;
  // info 持久化的启动副指令（工具配置中的值，成功启动后与草稿对比写回）
  launchParameters?: string;
  // info 启动副指令草稿（对话框输入值，启动请求携带）
  launchParametersDraft: string;
  // info 写启动副指令到工具配置（空串表示清空）
  setLaunchParameters: (value: string) => Promise<void>;
  // info 更新 provider 配置（启动所选模型写回默认）
  upsertProviderConfig: (
    providerId: string,
    partial: Pick<CliProviderConfig, 'modelId'> & Partial<CliProviderConfig>,
  ) => Promise<string>;
  isCurrentOwnLogin: boolean;
  isCurrentGateway: boolean;
  gatewayConfig: CliProviderConfig | undefined;
  setLaunchOpen: (open: boolean) => void;
  setDirectory: (dir: string) => Promise<void>;
  selectFolder: () => Promise<string | null>;
  refreshConfigs: () => Promise<void>;
  install: (toolId: string) => Promise<void>;
  // info 升级工具（targetVersion 可选：携带时定向升级，未携带时后端按 latest 升级）
  upgrade: (toolId: string, targetVersion?: string) => Promise<void>;
  remove: (toolId: string) => Promise<boolean>;
  launchTool: LaunchToolFn;
}

// info 安装/启动类操作 hook
export function useCliLaunchActions(deps: UseCliLaunchActionsDeps) {
  // info 当前窗口容器 id（确认框挂载到窗口内，避免被其他窗口遮挡）
  const { containerId } = useWindowWrapperConfigContext();

  const {
    selectedCliTool,
    isDeepSeekHarnessTool,
    deepSeekHarnessStop,
    isHermesTool,
    hermesDashboardStop,
    activeMeta,
    directory,
    selectedTerminal,
    currentProviderId,
    currentProviderConfig,
    launchModelId,
    launchParameters,
    launchParametersDraft,
    setLaunchParameters,
    upsertProviderConfig,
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
  } = deps;

  // info 安装工具并刷新配置（无论成败都刷新：成功 → installed；失败 → error；超时后端仍装 → installing 供卡片展示）
  const handleInstall = useCallback(async () => {
    try {
      await install(selectedCliTool);
    } catch {
      // info 错误已由 installError 内存态 + 版本卡持久错误行展示，不再向上冒泡
    } finally {
      void refreshConfigs().catch(() => undefined);
    }
  }, [selectedCliTool, install, refreshConfigs]);

  // info 升级工具并刷新配置（无论成败都刷新，与安装保持一致；携带目标版本定向升级）
  const handleUpgrade = useCallback(
    async (targetVersion?: string) => {
      try {
        await upgrade(selectedCliTool, targetVersion);
      } catch {
        // info 错误已由 installError 内存态 + 版本卡持久错误行展示，不再向上冒泡
      } finally {
        void refreshConfigs().catch(() => undefined);
      }
    },
    [selectedCliTool, upgrade, refreshConfigs],
  );

  // info 卸载工具（确认后执行并刷新配置；DSH/Hermes 卸载前先停止托管服务）
  const handleRemove = useCallback(() => {
    confirm({
      title: `卸载 ${activeMeta?.label ?? selectedCliTool}`,
      content: '卸载后需要重新安装才能使用该 CLI 工具，是否继续？',
      okText: '卸载',
      okType: 'danger',
      cancelText: '取消',
      containerId,
      onOk: async () => {
        // info DSH/Hermes 卸载前先停止服务，停止失败（服务仍占用）则中止卸载，避免残留进程
        if (isDeepSeekHarnessTool && !(await deepSeekHarnessStop())) {
          return;
        }
        if (isHermesTool && !(await hermesDashboardStop())) {
          return;
        }
        const ok = await remove(selectedCliTool);
        if (ok) {
          await refreshConfigs();
        }
      },
    });
  }, [
    activeMeta?.label,
    selectedCliTool,
    isDeepSeekHarnessTool,
    deepSeekHarnessStop,
    isHermesTool,
    hermesDashboardStop,
    remove,
    refreshConfigs,
    containerId,
  ]);

  // info 选择工作目录
  const handleSelectFolder = useCallback(async () => {
    const folder = await selectFolder();
    if (folder) {
      await setDirectory(folder);
    }
  }, [selectFolder, setDirectory]);

  // info 启动工具（组装启动参数并调用后端；gateway 走网关转发，own-login 不注入凭据）
  const handleLaunch = useCallback(async () => {
    if (!directory || !activeMeta) return;
    // info 启动副指令草稿：去空白后过白名单，不安全直接拦截（主进程启动器同源校验兜底）
    const trimmedParameters = launchParametersDraft.trim();
    if (trimmedParameters && !isSafeLaunchParameters(trimmedParameters)) {
      message.error('启动参数包含不安全字符，请检查后重试');
      return;
    }
    // info preset 映射键为 CodeCli 枚举，string 入参索引需适配
    const preset = CODE_CLI_TOOL_PRESET_MAP[selectedCliTool as CodeCli];
    // info 网关模式：真实 key 不落盘，model 转 providerId:model 地址格式
    const gatewayProviderId =
      isCurrentGateway &&
      typeof gatewayConfig?.config?.gatewayProviderId === 'string'
        ? gatewayConfig.config.gatewayProviderId
        : null;
    const launchProviderId = isCurrentOwnLogin
      ? CLI_OWN_LOGIN_PROVIDER_ID
      : (gatewayProviderId ?? currentProviderId ?? undefined);
    // info 启动模型传裸名（剥离目录前缀），避免 ANTHROPIC_MODEL 带斜杠；own-login 用 CLI 自身登录态不注入
    // info 优先使用启动对话框本次选择的模型，未选择时回退配置默认模型
    const selectedModelId = launchModelId ?? currentProviderConfig?.modelId;
    const resolvedLaunchModelId =
      launchProviderId && selectedModelId && !isCurrentOwnLogin
        ? stripModelPrefix(selectedModelId, launchProviderId)
        : undefined;
    const res = await launchTool({
      data: {
        toolId: selectedCliTool,
        executable: preset?.executable ?? activeMeta.id,
        directory,
        terminal: selectedTerminal ?? '',
        providerId: launchProviderId,
        modelId: resolvedLaunchModelId,
        gateway: isCurrentGateway && !!gatewayProviderId,
        // info 启动副指令：非空才携带（空串表示不追加）
        parameters: trimmedParameters || undefined,
      },
    });
    if (res.data?.data?.success) {
      message.success(`${activeMeta.label} 已启动`);
      // info 启动副指令写回工具配置（值变化才写，写回失败不阻断启动流程）
      if (trimmedParameters !== (launchParameters ?? '')) {
        try {
          await setLaunchParameters(trimmedParameters);
        } catch {
          // info 写回失败仅静默，不阻断已成功的启动
        }
      }
      // info 启动所选模型写回默认（下次启动默认使用该模型），写回失败不阻断启动流程
      if (
        launchModelId &&
        currentProviderId &&
        !isCurrentOwnLogin &&
        launchModelId !== currentProviderConfig?.modelId
      ) {
        try {
          await upsertProviderConfig(currentProviderId, { modelId: launchModelId });
          void refreshConfigs().catch(() => undefined);
        } catch {
          // info 写回失败仅静默，不阻断已成功的启动
        }
      }
      setLaunchOpen(false);
    } else {
      message.error(res.data?.data?.message ?? '启动失败');
    }
  }, [
    directory,
    activeMeta,
    selectedCliTool,
    selectedTerminal,
    currentProviderId,
    currentProviderConfig,
    launchModelId,
    launchParameters,
    launchParametersDraft,
    setLaunchParameters,
    upsertProviderConfig,
    refreshConfigs,
    launchTool,
    isCurrentOwnLogin,
    isCurrentGateway,
    gatewayConfig,
    setLaunchOpen,
  ]);

  // info own-login 去登录：拉起终端执行 CLI 登录流（loginFlow 固定 /login，不注入凭据）
  const handleLogin = useCallback(async () => {
    const preset = CODE_CLI_TOOL_PRESET_MAP[selectedCliTool as CodeCli];
    if (!preset || !activeMeta) return;
    // info 登录流也需要有效工作目录（后端做存在性校验），未设置时引导用户先选择
    if (!directory) {
      message.warning('请先在启动设置中选择工作目录');
      setLaunchOpen(true);
      return;
    }
    const res = await launchTool({
      data: {
        toolId: selectedCliTool,
        executable: preset.executable,
        directory,
        terminal: selectedTerminal ?? '',
        loginFlow: true,
      },
    });
    if (res.data?.data?.success) {
      message.success(`已在终端打开 ${activeMeta.label} 登录流程，请按提示完成登录`);
    } else {
      message.error(res.data?.data?.message ?? '启动登录流程失败');
    }
  }, [selectedCliTool, activeMeta, directory, selectedTerminal, launchTool, setLaunchOpen]);

  return {
    handleInstall,
    handleUpgrade,
    handleRemove,
    handleSelectFolder,
    handleLaunch,
    handleLogin,
  };
}
