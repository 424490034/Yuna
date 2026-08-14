// info 编码 CLI 面板业务逻辑 hook（状态组装 + 操作编排，适配 yuan 供应商体系）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message, Modal } from 'antd';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
  CodeCli,
  GATEWAY_CAPABLE_CLI_TOOLS,
  LOGIN_CAPABLE_CLI_TOOLS,
  PROVIDERLESS_CLI_TOOLS,
} from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../../../features/openclaw/lib/providers';
import { useProviderStore } from '../../../../../../../features/openclaw/stores/providers';
import {
  useClearCodeCliConfig,
  useGetAvailableTerminals,
  useLaunchCodeCliTool,
  useWriteCodeCliConfig,
} from '../../../../../../../apis/aiRuntime/codeCli';
import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../../../shared/data/presets/codeCliTools';
import { CLI_TOOL_IDS, CLI_TOOLS } from '../constants/cliTools';
import {
  OWN_LOGIN_PROVIDER,
  buildGatewayProviderAccount,
} from '../constants/cliVirtualProviders';
import type { CodeToolMeta } from '../types';
import { useCliToolInstall } from './useCliToolInstall';
import { useCliVersionStatuses } from './useCliVersionStatuses';
import { useCodeCli } from './useCodeCli';
import { useConfigMetadata } from './useConfigMetadata';
import { useOpenClawGatewayController } from './useOpenClawGatewayController';
import { useSortedSupportedProviders } from './useSortedSupportedProviders';

// info 剥离模型目录 id 的 provider 前缀（"anthropic/claude-sonnet-4-5" → "claude-sonnet-4-5"）
// info 模型目录 id 为 provider/model 完整格式，写盘/启动需裸模型名（与 provider-service 同款剥离）
function stripModelPrefix(modelId: string, providerId: string): string {
  const prefix = `${providerId}/`;
  return modelId.startsWith(prefix) ? modelId.slice(prefix.length) : modelId;
}

/** 编码 CLI 面板业务逻辑 hook */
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
  const terminals = useMemo(() => terminalsRes.data?.data?.terminals ?? [], [terminalsRes.data]);
  // info 启动 / 写配置 / 清配置请求句柄
  const [launchRes, launchTool] = useLaunchCodeCliTool();
  const [, writeConfig] = useWriteCodeCliConfig();
  const [, clearConfig] = useClearCodeCliConfig();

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
  // info OpenClaw gateway 控制器（状态轮询 + 启停 + 打开控制台）
  const openclawGateway = useOpenClawGatewayController();
  // info 当前启用的是否 own-login 虚拟条目（CLI 自身登录，无需模型）
  const isCurrentOwnLogin = currentProviderId === CLI_OWN_LOGIN_PROVIDER_ID;
  // info 当前启用的是否网关虚拟条目
  const isCurrentGateway = currentProviderId === CLI_API_GATEWAY_PROVIDER_ID;
  // info 网关配置记录（config.gatewayProviderId 为底层供应商，modelId 为所选模型）
  const gatewayConfig = currentProviderId ? providerConfigs[currentProviderId] : undefined;
  // info 启动前需选择模型提示（已启用但未选模型；own-login 无需模型不提示）
  const showSelectionHint =
    !!currentProviderId && !!currentProviderConfig && !currentProviderConfig.modelId;
  // info 当前模型展示名称
  const currentProviderModelName = useMemo(() => {
    if (!currentProviderId || !currentProviderConfig?.modelId) return undefined;
    const provider = accounts.find((account) => account.id === currentProviderId);
    return provider ? resolveProviderMeta(provider, currentProviderConfig).modelName : undefined;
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

  // info 供应商摘要（Sidebar 展示 providerName / modelName）
  const providerSummaries = useMemo(() => {
    const next: Record<string, string> = {};
    for (const tool of CLI_TOOLS) {
      const toolState = configs[tool.value];
      const providerId = toolState?.current;
      if (!providerId) continue;
      // info own-login 虚拟条目摘要
      if (providerId === CLI_OWN_LOGIN_PROVIDER_ID) {
        next[tool.value] = '使用 CLI 自身登录';
        continue;
      }
      const provider = accounts.find((account) => account.id === providerId);
      // info 网关虚拟条目摘要（本地网关 / 模型名）；其余不在账户列表的 provider 视为已删除
      if (!provider) {
        if (providerId === CLI_API_GATEWAY_PROVIDER_ID) {
          const gatewayModel = toolState.providers[providerId]?.modelId;
          next[tool.value] = gatewayModel ? `本地网关 / ${gatewayModel}` : '本地 API 网关';
        } else {
          next[tool.value] = '供应商已删除';
        }
        continue;
      }
      const meta = resolveProviderMeta(provider, toolState.providers[providerId]);
      next[tool.value] = meta.modelName
        ? `${meta.providerName} / ${meta.modelName}`
        : meta.providerName;
    }
    return next;
  }, [configs, accounts, resolveProviderMeta]);

  // info 配置编辑面板编辑中的供应商
  const [editingProvider, setEditingProvider] = useState<ProviderAccount | null>(null);
  // info 启动对话框可见
  const [launchOpen, setLaunchOpen] = useState(false);
  // info 网关配置面板可见（选底层供应商 + 模型）
  const [gatewayConfigOpen, setGatewayConfigOpen] = useState(false);
  // info 启用/停用操作中的 provider id
  const [togglingProviderId, setTogglingProviderId] = useState<string | null>(null);

  // info 写配置并启用 provider（统一错误处理）
  const enableProvider = useCallback(
    async (payload: {
      providerId?: string;
      ownLogin?: boolean;
      gateway?: boolean;
      apiKey?: string;
      baseUrl?: string;
      model?: string;
      config?: Record<string, unknown>;
    }) => {
      setTogglingProviderId(payload.providerId ?? CLI_OWN_LOGIN_PROVIDER_ID);
      try {
        const res = await writeConfig({ data: { toolId: selectedCliTool, ...payload } });
        if (!res.data?.data?.success) {
          throw new Error(res.data?.data?.message ?? '启用失败');
        }
        // info 启用后选中对应条目（own-login 选中虚拟条目；gateway 选中网关虚拟条目；其余按 payload.providerId）
        setCurrentProvider(
          payload.ownLogin
            ? CLI_OWN_LOGIN_PROVIDER_ID
            : payload.gateway
              ? CLI_API_GATEWAY_PROVIDER_ID
              : payload.providerId ?? null,
        );
      } catch (error) {
        message.error(`启用失败：${(error as Error).message}`);
      } finally {
        setTogglingProviderId(null);
      }
    },
    [selectedCliTool, writeConfig, setCurrentProvider],
  );

  // info 安装工具并刷新配置
  const handleInstall = useCallback(async () => {
    await install(selectedCliTool);
    await refreshConfigs();
  }, [selectedCliTool, install, refreshConfigs]);

  // info 升级工具并刷新配置
  const handleUpgrade = useCallback(async () => {
    await upgrade(selectedCliTool);
    await refreshConfigs();
  }, [selectedCliTool, upgrade, refreshConfigs]);

  // info 卸载工具（确认后执行并刷新配置）
  const handleRemove = useCallback(() => {
    Modal.confirm({
      title: `卸载 ${activeMeta?.label ?? selectedCliTool}`,
      content: '卸载后需要重新安装才能使用该 CLI 工具，是否继续？',
      okText: '卸载',
      okButtonProps: { danger: true },
      cancelText: '取消',
      getContainer: () => document.getElementById('ai-content-wrapper')!,
      onOk: async () => {
        const ok = await remove(selectedCliTool);
        if (ok) {
          await refreshConfigs();
        }
      },
    });
  }, [activeMeta?.label, selectedCliTool, remove, refreshConfigs]);

  // info 启用/停用供应商（写/清配置文件 + 更新 current；own-login/gateway 走专属分支）
  const handleToggleCurrent = useCallback(
    async (provider: ProviderAccount) => {
      // info 停用：清除受管配置片段并取消选中
      if (currentProviderId === provider.id) {
        setTogglingProviderId(provider.id);
        try {
          await clearConfig({ data: { toolId: selectedCliTool } });
          setCurrentProvider(null);
        } catch {
          message.error('停用失败');
        } finally {
          setTogglingProviderId(null);
        }
        return;
      }
      // info own-login：CLI 使用自身登录态，仅写入工具参数（剥离受管凭证/模型键）
      if (provider.id === CLI_OWN_LOGIN_PROVIDER_ID) {
        await enableProvider({
          ownLogin: true,
          providerId: CLI_OWN_LOGIN_PROVIDER_ID,
          config: providerConfigs[provider.id]?.config,
        });
        return;
      }
      // info 网关条目：已有底层供应商 + 模型直接启用，否则打开网关配置面板
      if (provider.id === CLI_API_GATEWAY_PROVIDER_ID) {
        const gatewayCfg = providerConfigs[provider.id];
        const gatewayProviderId =
          typeof gatewayCfg?.config?.gatewayProviderId === 'string'
            ? gatewayCfg.config.gatewayProviderId
            : null;
        if (gatewayProviderId && gatewayCfg?.modelId) {
          await enableProvider({
            providerId: gatewayProviderId,
            gateway: true,
            // info 网关底层供应商前缀剥离，避免写盘时叠加 providerId 前缀
            model: stripModelPrefix(gatewayCfg.modelId, gatewayProviderId),
          });
        } else {
          setGatewayConfigOpen(true);
        }
        return;
      }
      // info 已选模型：写配置文件并启用（透传用户所选模型，避免回退账户默认模型）
      const selectedModelId = providerConfigs[provider.id]?.modelId;
      if (selectedModelId) {
        await enableProvider({
          providerId: provider.id,
          model: stripModelPrefix(selectedModelId, provider.id),
        });
        return;
      }
      // info 未选模型：打开配置面板选择
      setEditingProvider(provider);
    },
    [
      currentProviderId,
      providerConfigs,
      selectedCliTool,
      clearConfig,
      setCurrentProvider,
      enableProvider,
    ],
  );

  // info 配置面板提交：保存配置，当前项同步写配置文件（detailed 模式 modelId 为 null，不写主模型）
  const handleConfigSubmit = useCallback(
    async (input: {
      modelId: string | null;
      config: Record<string, unknown>;
      modelMeta?: { modelLabel?: string; contextWindow?: number; supportsReasoning?: boolean };
    }) => {
      if (!editingProvider) return;
      const { modelId, config, modelMeta } = input;
      await upsertProviderConfig(editingProvider.id, { modelId, config });
      if (currentProviderId === editingProvider.id) {
        const res = await writeConfig({
          data: {
            toolId: selectedCliTool,
            providerId: editingProvider.id,
            // info 携带 configBlob，保证权限模式/推理开关等工具参数真实落盘
            config,
            // info 透传用户所选模型（剥离目录前缀），避免落盘回退账户默认模型
            model: modelId ? stripModelPrefix(modelId, editingProvider.id) : undefined,
            modelMeta,
          },
        });
        if (!res.data?.data?.success) {
          throw new Error(res.data?.data?.message ?? '配置写入失败');
        }
      }
    },
    [editingProvider, upsertProviderConfig, currentProviderId, selectedCliTool, writeConfig],
  );

  // info 网关配置提交：保存底层供应商 + 模型，若网关已是当前项则立即写配置启用
  const handleGatewaySubmit = useCallback(
    async (input: {
      modelId: string;
      providerId: string;
      config: Record<string, unknown>;
      modelMeta?: { modelLabel?: string; contextWindow?: number; supportsReasoning?: boolean };
    }) => {
      await upsertProviderConfig(CLI_API_GATEWAY_PROVIDER_ID, {
        modelId: input.modelId,
        config: input.config,
      });
      if (currentProviderId === CLI_API_GATEWAY_PROVIDER_ID) {
        const res = await writeConfig({
          data: {
            toolId: selectedCliTool,
            providerId: input.providerId,
            gateway: true,
            // info 底层供应商前缀剥离，后端拼 providerId:model 地址时不再重复
            model: stripModelPrefix(input.modelId, input.providerId),
            modelMeta: input.modelMeta,
          },
        });
        if (!res.data?.data?.success) {
          throw new Error(res.data?.data?.message ?? '网关配置写入失败');
        }
      }
    },
    [upsertProviderConfig, currentProviderId, selectedCliTool, writeConfig],
  );

  // info 切换工具：清理弹窗/编辑态，避免配置错写入其他工具
  const handleSelectTool = useCallback(
    (tool: CodeCli) => {
      setEditingProvider(null);
      setLaunchOpen(false);
      setGatewayConfigOpen(false);
      selectTool(tool);
    },
    [selectTool],
  );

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
    const preset = CODE_CLI_TOOL_PRESET_MAP[selectedCliTool];
    // info 网关模式：真实 key 不落盘，model 转 providerId:model 地址格式
    const gatewayProviderId =
      isCurrentGateway && typeof gatewayConfig?.config?.gatewayProviderId === 'string'
        ? gatewayConfig.config.gatewayProviderId
        : null;
    const launchProviderId = isCurrentOwnLogin
      ? CLI_OWN_LOGIN_PROVIDER_ID
      : (gatewayProviderId ?? currentProviderId ?? undefined);
    // info 启动模型传裸名（剥离目录前缀），避免 ANTHROPIC_MODEL 带斜杠；own-login 用 CLI 自身登录态不注入
    const selectedModelId = currentProviderConfig?.modelId;
    const launchModelId =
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
        modelId: launchModelId,
        gateway: isCurrentGateway && !!gatewayProviderId,
      },
    });
    if (res.data?.data?.success) {
      message.success(`${activeMeta.label} 已启动`);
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
    launchTool,
    isCurrentOwnLogin,
    isCurrentGateway,
    gatewayConfig,
  ]);

  // info 启动入口：provider-less 直接启动；已启用未选模型先补选模型（own-login 无需模型；gateway 打开网关配置面板）
  const handleStart = useCallback(() => {
    if (isCurrentGateway && !currentProviderConfig?.modelId) {
      setGatewayConfigOpen(true);
      return;
    }
    if (!isProviderless && currentProviderId && !currentProviderConfig?.modelId) {
      const provider = accounts.find((account) => account.id === currentProviderId);
      if (provider) {
        setEditingProvider(provider);
        return;
      }
    }
    setLaunchOpen(true);
  }, [
    isProviderless,
    currentProviderId,
    currentProviderConfig?.modelId,
    accounts,
    isCurrentGateway,
  ]);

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
    versionCard: isOpenClawTool
      ? // info OpenClaw：gateway 模式（启停 + 仪表盘），不走安装/版本链路
        {
          visible: true,
          gatewayMode: true,
          gatewayRunning: openclawGateway.isRunning,
          gatewayBusy: openclawGateway.busy,
          onOpenDashboard: openclawGateway.openDashboard,
          canLaunch: false,
          launching: false,
          running: false,
          stopping: false,
        }
      : {
          visible: !isProviderless,
          // info own-login / gateway 启用后同样可启动（own-login 用 CLI 自身登录态）
          canLaunch: !isProviderless && !!currentProviderId,
          launching: launchRes?.loading ?? false,
          running: false,
          stopping: false,
        },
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
      // info OpenClaw 走 gateway 启停，其余按常规启动逻辑
      start: isOpenClawTool ? openclawGateway.start : handleStart,
      stop: isOpenClawTool ? openclawGateway.stop : () => undefined,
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
    },
  };
}
