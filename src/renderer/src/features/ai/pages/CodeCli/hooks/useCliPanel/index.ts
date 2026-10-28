// info 编码 CLI 面板业务逻辑 hook（状态组装 + 操作编排，适配 yuan 供应商体系）

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  GATEWAY_CAPABLE_CLI_TOOLS,
  LOGIN_CAPABLE_CLI_TOOLS,
} from '../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../openclaw/lib/providers';
import {
  useClearCodeCliConfig,
  useGetAvailableTerminals,
  useLaunchCodeCliTool,
  useWriteCodeCliConfig,
} from '../../../../../../apis/aiRuntime/codeCli';
import { useToolDependents, useBinaryPreferenceQuery } from '../../../../../../apis/aiRuntime/binary';
import { CLI_TOOL_IDS, CLI_TOOLS, CUSTOM_TOOL_ICON } from '../../constants/cliTools';
import {
  OWN_LOGIN_PROVIDER,
  buildGatewayProviderAccount,
} from '../../constants/cliVirtualProviders';
import { useCliToolInstall } from '../useCliToolInstall';
import { useCliVersionStatuses } from '../useCliVersionStatuses';
import { useCodeCli } from '../useCodeCli';
import { useYunaCodeCliSource } from '../useYunaCodeCliSource';
import { useConfigMetadata } from '../useConfigMetadata';
import { useDeepSeekHarnessController } from '../useDeepSeekHarnessController';
import { useHermesDashboardController } from '../useHermesDashboardController';
import { useOpenClawGatewayController } from '../useOpenClawGatewayController';
import { useSortedSupportedProviders } from '../useSortedSupportedProviders';
import { useProviderSummaries } from './useProviderSummaries';
import { useCliDerived } from './useCliDerived';
import { useCliActions } from './useCliActions';
import { useCliConfigSubmit } from './useCliConfigSubmit';
import { useCliLaunchActions } from './useCliLaunchActions';
import { stripModelPrefix } from './utils';
import { buildVersionCard } from './versionCard';
import type { CliToolOption } from '../../types';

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
    pinnedTools,
    upsertProviderConfig,
    setCurrentProvider,
    reorderProviders,
    selectTool,
    togglePinTool,
    setTerminal,
    setDirectory,
    setLaunchParameters,
    launchParameters,
    selectFolder,
    refreshConfigs,
  } = useCodeCli();

  // info 供应商/模型列表唯一来源：yuna settings 平台桥（宿主账户仅补齐缺失字段）
  const {
    accounts,
    models,
    error: modelSourceError,
    isLoading: modelsLoading,
    refresh: refreshModelSource,
  } = useYunaCodeCliSource();
  // info 二进制偏好查询（customTools 数据源；manual:false 自动首查，增删改后 refreshBinary 联动）
  const [{ data: binaryData }, refreshBinary] = useBinaryPreferenceQuery();
  // info 自定义工具列表（后端偏好数据，无数据时回退空数组；useMemo 稳定引用，避免下游 useMemo 每渲染重建）
  const customTools = useMemo(() => binaryData?.data?.customTools ?? [], [binaryData]);
  // info 工具安装/升级/卸载操作
  const { install, upgrade, remove, installingTools, upgradingTools, installError } =
    useCliToolInstall();
  // info 当前工具的安装错误（仅展示归属当前工具的错误信息，避免串到其他工具）
  const currentInstallError =
    installError?.toolId === selectedCliTool ? installError.message : undefined;
  // info 工具版本状态聚合（内置工具 + 自定义工具名一并纳入，保证自定义工具状态卡可用）
  const statuses = useCliVersionStatuses(
    [...CLI_TOOL_IDS, ...customTools.map((tool) => tool.name)],
    configs,
  );
  // info 侧栏工具选项（内置工具 + 自定义工具行，自定义行用通用图标）
  const sidebarTools = useMemo<readonly CliToolOption[]>(() => {
    const customRows = customTools.map<CliToolOption>((tool) => ({
      value: tool.name,
      label: tool.name,
      icon: CUSTOM_TOOL_ICON,
    }));
    return [...CLI_TOOLS, ...customRows];
  }, [customTools]);
  // info 自定义工具增删改完成后刷新（联动侧栏自定义工具行；传参可选，无副作用）
  const onCustomToolsChanged = useCallback(() => {
    void refreshBinary();
  }, [refreshBinary]);
  // info 当前选中工具依赖者（卸载阻断预展示；切换工具时重置）
  const [, getDependents] = useToolDependents();
  const getDependentsRef = useRef(getDependents);
  getDependentsRef.current = getDependents;
  const [dependents, setDependents] = useState<string[]>([]);
  useEffect(() => {
    let cancelled = false;
    setDependents([]);
    getDependentsRef
      .current({ data: { name: selectedCliTool } })
      .then((res) => {
        if (!cancelled) setDependents(res.data?.data?.dependents ?? []);
      })
      .catch(() => {
        if (!cancelled) setDependents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCliTool]);
  // info 合并卸载阻断原因到选中工具（文案与后端 removeTool 阻断 message 一致）
  const statusesWithBlock = useMemo(() => {
    if (dependents.length === 0) return statuses;
    const blockReason = `存在依赖该工具的已安装工具，无法安全卸载：${dependents.join('、')}`;
    return {
      ...statuses,
      [selectedCliTool]: { ...statuses[selectedCliTool], uninstallBlockReason: blockReason },
    };
  }, [statuses, dependents, selectedCliTool]);
  // info 配置元信息（协议过滤 + 模型过滤 + 展示名称；模型列表来自 yuna 数据源）
  const { filterProviders, makeModelFilter, resolveProviderMeta } = useConfigMetadata(
    selectedCliTool,
    models,
  );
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
  // info Hermes Dashboard 控制器（状态轮询 + 启停 + 系统浏览器打开 Web UI）
  const hermesDashboard = useHermesDashboardController({ selectedCliTool });
  // info 派生状态（activeMeta / 工具分类 / 网关与 own-login 判定 / 当前模型名）
  const {
    activeMeta,
    isProviderless,
    isOpenClawTool,
    isDeepSeekHarnessTool,
    isHermesTool,
    isCurrentOwnLogin,
    isCurrentGateway,
    gatewayConfig,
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
  // info 启动对话框本次选择的模型 id（完整 provider/model 格式；null 使用配置默认）
  const [launchModelId, setLaunchModelId] = useState<string | null>(null);
  // info 启动副指令草稿（对话框输入，启动成功后写回工具配置）
  const [launchParametersDraft, setLaunchParametersDraft] = useState('');
  // info 网关配置面板可见（选底层供应商 + 模型）
  const [gatewayConfigOpen, setGatewayConfigOpen] = useState(false);
  // info 启用/停用操作中的 provider id
  const [togglingProviderId, setTogglingProviderId] = useState<string | null>(null);

  // info 当前供应商/配置变化时重置启动模型为配置默认模型
  useEffect(() => {
    setLaunchModelId(currentProviderConfig?.modelId ?? null);
  }, [currentProviderConfig?.modelId]);

  // info 启动对话框打开时以持久化的启动副指令重置草稿（关闭期间的草稿下次打开不残留）
  useEffect(() => {
    if (launchOpen) setLaunchParametersDraft(launchParameters ?? '');
  }, [launchOpen, launchParameters]);

  // info 当前 provider 账户（启动模型选项来源：主模型 + 备用模型）
  const currentLaunchProvider = useMemo(
    () => accounts.find((account) => account.id === currentProviderId) ?? null,
    [accounts, currentProviderId],
  );
  // info 启动对话框可选模型（当前 provider 配置的主模型 + 备用模型，构造完整 id 并去重）
  const launchModelOptions = useMemo(() => {
    if (!currentLaunchProvider) return [];
    const seen = new Set<string>();
    const options: { id: string; name: string }[] = [];
    for (const rawModel of [
      currentLaunchProvider.model,
      ...(currentLaunchProvider.fallbackModels ?? []),
    ]) {
      const model = rawModel?.trim();
      if (!model) continue;
      const bare = stripModelPrefix(model, currentLaunchProvider.id);
      if (!bare || seen.has(bare)) continue;
      seen.add(bare);
      options.push({ id: `${currentLaunchProvider.id}/${bare}`, name: bare });
    }
    return options;
  }, [currentLaunchProvider]);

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
    isHermesTool,
    deepSeekHarnessStop: deepSeekHarness.onStop,
    hermesDashboardStop: hermesDashboard.onStop,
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
  });

  return {
    selectedCliTool,
    activeMeta,
    statuses: statusesWithBlock,
    isProviderless,
    isOpenClawTool,
    currentProviderModelName,
    providerSummaries,
    installingTools,
    upgradingTools,
    currentInstallError,
    versionCard: buildVersionCard({
      isOpenClawTool,
      isDeepSeekHarnessTool,
      isHermesTool,
      isProviderless,
      currentProviderId,
      currentProviderConfig,
      // info 未安装时启动类操作不可用（引导先安装）
      installed: statuses[selectedCliTool]?.installed ?? false,
      launchLoading: launchRes?.loading ?? false,
      openclawGateway,
      deepSeekHarness,
      hermesDashboard,
    }),
    supportedProviders,
    providerConfigs,
    currentProviderId,
    resolveProviderMeta,
    togglingProviderId,
    editingProvider,
    launchOpen,
    // info 启动对话框本次选择的模型 id + 可选模型列表 + 选择回调（由 CodeCliPanel 传入 LaunchDialog）
    launchModelId,
    launchModelOptions,
    setLaunchModelId,
    // info 启动副指令草稿 + 修改回调（由 CodeCliPanel 传入 LaunchDialog）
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
    handlers: {
      selectTool: handleSelectTool,
      togglePin: togglePinTool,
      install: handleInstall,
      upgrade: handleUpgrade,
      remove: handleRemove,
      // info OpenClaw 走 gateway 启停，DSH/Hermes 走托管服务启停，其余按常规启动逻辑
      start: isOpenClawTool
        ? openclawGateway.start
        : isDeepSeekHarnessTool
          ? deepSeekHarness.onLaunch
          : isHermesTool
            ? hermesDashboard.onLaunch
            : handleStart,
      stop: isOpenClawTool
        ? openclawGateway.stop
        : isDeepSeekHarnessTool
          ? deepSeekHarness.onStop
          : isHermesTool
            ? hermesDashboard.onStop
            : () => undefined,
      // info DSH/Hermes Web UI 打开入口（系统浏览器）
      openWebUi: isDeepSeekHarnessTool
        ? deepSeekHarness.onOpenWebUi
        : isHermesTool
          ? hermesDashboard.onOpenWebUi
          : undefined,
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
