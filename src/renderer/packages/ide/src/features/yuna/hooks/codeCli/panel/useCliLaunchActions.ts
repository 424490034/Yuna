// info 编码 CLI 面板启动/登录/目录类操作（安装/升级/卸载拆分至 useCliInstallActions）
// info 平移改点：message → useAntdStatic + setDirectory/selectFolder 经 writeToolState（core.writeConfig）实现
import { useCallback, useRef } from 'react';
import {
  CLI_OWN_LOGIN_PROVIDER_ID,
  CodeCli,
  CliProviderConfig,
  CodeCliToolState,
  readCliGatewaySource,
} from '../../../../../../../../../shared/types/codeCli';
import { isSafeLaunchParameters } from '../../../../../../../../../shared/utils/launchParameters';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../../shared/data/presets/codeCliTools';
import { useLaunchCodeCliTool } from '../../../apis/codeCli';
import { useI18n } from '../../../i18n';
import { useAntdStatic } from '../../../components/settings/codeCli/useAntdStatic';
import { IpcMainKey } from '../../../../../../../../../main/consts';
import type { CodeToolMeta } from '../types';
import { stripModelPrefix } from './useCliPanelPure';

// info 启动请求函数类型（useLaunchCodeCliTool 返回的触发函数）
type LaunchToolFn = ReturnType<typeof useLaunchCodeCliTool>[1];

// info 启动/登录/目录类操作依赖集合
interface UseCliLaunchActionsDeps {
  // info 目标工具 id（视图模型绑定）
  toolId: string;
  // info 当前工具元信息
  activeMeta: CodeToolMeta | undefined;
  // info 当前工具的工作目录
  directory: string | undefined;
  // info 当前工具选择的终端
  selectedTerminal: string | undefined;
  // info 当前启用的 provider id
  currentProviderId: string | null;
  // info 当前启用的 provider 配置
  currentProviderConfig: CliProviderConfig | null;
  // info 启动对话框本次选择的模型 id（完整 provider/model 格式；null 使用配置默认）
  launchModelId: string | null;
  // info 更新 provider 配置（启动所选模型写回默认）
  upsertProviderConfig: (
    providerId: string,
    partial: Pick<CliProviderConfig, 'modelId'> & Partial<CliProviderConfig>,
  ) => Promise<string>;
  // info 当前启用的是否 own-login 虚拟条目
  isCurrentOwnLogin: boolean;
  // info 当前启用的是否网关虚拟条目
  isCurrentGateway: boolean;
  // info 网关配置记录
  gatewayConfig: CliProviderConfig | undefined;
  // info 打开/关闭启动对话框
  setLaunchOpen: (open: boolean) => void;
  // info 手动刷新配置
  refreshConfigs: () => Promise<void>;
  // info 启动工具请求句柄
  launchTool: LaunchToolFn;
  // info 写单工具状态（core.writeConfig 绑定 toolId）
  writeToolState: (patch: (prev: CodeCliToolState) => CodeCliToolState) => Promise<void>;
}

// info 启动/登录/目录类操作 hook
export function useCliLaunchActions(deps: UseCliLaunchActionsDeps) {
  const {
    toolId,
    activeMeta,
    directory,
    selectedTerminal,
    currentProviderId,
    currentProviderConfig,
    launchModelId,
    upsertProviderConfig,
    isCurrentOwnLogin,
    isCurrentGateway,
    gatewayConfig,
    setLaunchOpen,
    refreshConfigs,
    launchTool,
    writeToolState,
  } = deps;

  // info 上下文化 message 句柄（替代旧 antd 静态 message）
  const { message } = useAntdStatic();
  // info i18n 翻译函数（目录选择器标题/启动与登录提示可见文案）
  const { t } = useI18n();
  // info message 以 ref 持有，避免回调依赖随渲染重建
  const messageRef = useRef(message);
  messageRef.current = message;

  // info 设置工作目录（写 store directory 字段）
  const setDirectory = useCallback(
    async (dir: string) => {
      await writeToolState((prev) => ({ ...prev, directory: dir }));
    },
    [writeToolState],
  );

  // info 打开系统目录选择器并写入工作目录（走主进程 dialog:open IPC）
  const selectFolder = useCallback(async (): Promise<string | null> => {
    const result = (await window.electron?.ipcRenderer.invokeMessage(
      IpcMainKey.DialogOpen,
      [
        {
          title: t('settings.codeCli.panel.selectWorkdirTitle'),
          buttonLabel: t('settings.codeCli.panel.selectWorkdirButton'),
          properties: ['openDirectory', 'createDirectory'],
        },
      ],
    )) as { canceled: boolean; filePaths: string[] } | undefined;
    if (!result?.canceled && result?.filePaths?.length) {
      const folderPath = result.filePaths[0];
      await setDirectory(folderPath);
      return folderPath;
    }
    return null;
  }, [setDirectory, t]);

  // info 选择工作目录（选择器返回目录后写回）
  const handleSelectFolder = useCallback(async () => {
    const folder = await selectFolder();
    if (folder) {
      await setDirectory(folder);
    }
  }, [selectFolder, setDirectory]);

  // info 启动工具（组装启动参数并调用后端；gateway 走网关转发，own-login 不注入凭据）
  const handleLaunch = useCallback(async () => {
    if (!directory || !activeMeta) return;
    // info 启动副指令读当前 providerConfig（配置编辑弹窗维护）：去空白后过白名单，不安全直接拦截（主进程启动器同源校验兜底）
    const trimmedParameters = (currentProviderConfig?.parameters ?? '').trim();
    if (trimmedParameters && !isSafeLaunchParameters(trimmedParameters)) {
      messageRef.current.error(t('settings.codeCli.dialog.launch.parametersUnsafe'));
      return;
    }
    // info preset 映射键为 CodeCli 枚举，string 入参索引需适配
    const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
    // info 网关来源与已配置网关引用
    const gatewaySource = readCliGatewaySource(gatewayConfig?.config);
    const isConfiguredGateway = isCurrentGateway && gatewaySource === 'configured';
    const configuredGatewayId =
      isConfiguredGateway && typeof gatewayConfig?.config?.gatewayId === 'string'
        ? gatewayConfig.config.gatewayId
        : null;
    const configuredGatewayModelId =
      isConfiguredGateway &&
      typeof gatewayConfig?.config?.gatewayModelId === 'string'
        ? gatewayConfig.config.gatewayModelId
        : null;
    // info 已配置网关锁定供应商 id（providerId:modelId 地址语义；缺省按网关优先级挑选）
    const configuredGatewayModelProviderId =
      isConfiguredGateway &&
      typeof gatewayConfig?.config?.gatewayModelProviderId === 'string'
        ? gatewayConfig.config.gatewayModelProviderId
        : null;
    // info 内置网关：底层供应商 id（真实 key 不落盘，model 转 providerId:model 地址）
    const gatewayProviderId =
      isCurrentGateway &&
      !isConfiguredGateway &&
      typeof gatewayConfig?.config?.gatewayProviderId === 'string'
        ? gatewayConfig.config.gatewayProviderId
        : null;
    const launchProviderId = isCurrentOwnLogin
      ? CLI_OWN_LOGIN_PROVIDER_ID
      : isConfiguredGateway
        ? undefined
        : (gatewayProviderId ?? currentProviderId ?? undefined);
    // info 启动模型传裸名（剥离目录前缀）；已配置网关直接使用裸模型，own-login 不注入
    const selectedModelId = launchModelId ?? currentProviderConfig?.modelId;
    const resolvedLaunchModelId = isConfiguredGateway
      ? (configuredGatewayModelId ?? undefined)
      : launchProviderId && selectedModelId && !isCurrentOwnLogin
        ? stripModelPrefix(selectedModelId, launchProviderId)
        : undefined;
    const res = await launchTool({
      data: {
        toolId,
        executable: preset?.executable ?? activeMeta.id,
        directory,
        terminal: selectedTerminal ?? '',
        providerId: launchProviderId,
        modelId: resolvedLaunchModelId,
        gateway: isConfiguredGateway
          ? true
          : isCurrentGateway && !!gatewayProviderId,
        ...(isConfiguredGateway
          ? {
              gatewaySource: 'configured' as const,
              gatewayId: configuredGatewayId ?? undefined,
              gatewayModelProviderId: configuredGatewayModelProviderId ?? undefined,
            }
          : {}),
        // info 启动副指令：非空才携带（空串表示不追加）
        parameters: trimmedParameters || undefined,
      },
    });
    if (res.data?.data?.success) {
      messageRef.current.success(t('settings.codeCli.panel.launched', { tool: activeMeta.label }));
      // info 启动所选模型写回默认（下次启动默认使用该模型），写回失败不阻断启动流程
      if (
        launchModelId &&
        currentProviderId &&
        !isCurrentOwnLogin &&
        !isConfiguredGateway &&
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
      messageRef.current.error(res.data?.data?.message ?? t('settings.codeCli.panel.startFailed'));
    }
  }, [
    directory,
    activeMeta,
    toolId,
    selectedTerminal,
    currentProviderId,
    currentProviderConfig,
    launchModelId,
    upsertProviderConfig,
    refreshConfigs,
    launchTool,
    isCurrentOwnLogin,
    isCurrentGateway,
    gatewayConfig,
    setLaunchOpen,
    t,
  ]);

  // info own-login 去登录：拉起终端执行 CLI 登录流（loginFlow 固定 /login，不注入凭据）
  const handleLogin = useCallback(async () => {
    const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
    if (!preset || !activeMeta) return;
    // info 登录流也需要有效工作目录（后端做存在性校验），未设置时引导用户先选择
    if (!directory) {
      messageRef.current.warning(t('settings.codeCli.panel.selectWorkdirFirst'));
      setLaunchOpen(true);
      return;
    }
    const res = await launchTool({
      data: {
        toolId,
        executable: preset.executable,
        directory,
        terminal: selectedTerminal ?? '',
        loginFlow: true,
      },
    });
    if (res.data?.data?.success) {
      messageRef.current.success(t('settings.codeCli.panel.loginFlowStarted', { tool: activeMeta.label }));
    } else {
      messageRef.current.error(res.data?.data?.message ?? t('settings.codeCli.panel.loginFlowFailed'));
    }
  }, [toolId, activeMeta, directory, selectedTerminal, launchTool, setLaunchOpen, t]);

  return {
    handleSelectFolder,
    handleLaunch,
    handleLogin,
    setDirectory,
    selectFolder,
  };
}
