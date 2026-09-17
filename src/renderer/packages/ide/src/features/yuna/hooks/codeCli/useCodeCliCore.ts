// info 编码 CLI 核心层（单例：配置存储 + 供应商账户 + 版本状态 + 模型目录 + 控制器 + 强刷信号）；所有展开面板共享本层，不随面板展开/收起销毁；每工具派生计算在 useToolPanelViewModel
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CodeCli } from '../../../../../../../../shared/types/codeCli';
import type {
  CliProviderConfig,
  CodeCliConfigs,
  CodeCliToolState,
  TerminalInfo,
} from '../../../../../../../../shared/types/codeCli';
import type { CustomToolDefinition } from '../../../../../../../../shared/types/binary';
import type { ProviderAccount } from '../../types/codeCli';
import { useGetAvailableTerminals } from '../../apis/codeCli';
import { useBinaryPreferenceQuery, useToolDependents } from '../../apis/binary';
import { useI18n } from '../../i18n';
import {
  CLI_TOOLS,
  CLI_TOOL_IDS,
  CUSTOM_TOOL_ICON,
} from '../../components/settings/codeCli/cliTools';
import type { CliToolOption } from './types';
import { useCodeCliSettings } from './useCodeCliSettings';
import { useOpenClawProviderAccounts } from './useOpenClawProviderAccounts';
import { useCliVersionStatuses } from './useCliVersionStatuses';
import { useCliToolInstall } from './useCliToolInstall';
import { useConfigMetadata } from './useConfigMetadata';
import type { CodeCliModelMeta } from './useConfigMetadata';
import { useDeepSeekHarnessController } from './useDeepSeekHarnessController';
import type { DeepSeekHarnessController } from './useDeepSeekHarnessController';
import { useHermesDashboardController } from './useHermesDashboardController';
import type { HermesDashboardController } from './useHermesDashboardController';
import { useOpenClawGatewayController } from './useOpenClawGatewayController';
import type { OpenClawGatewayController } from './useOpenClawGatewayController';
import { buildProviderSummaries, readToolState } from './panel/useCliPanelPure';
import type { ProviderMetaResolver } from './panel/useCliPanelPure';

// info 核心层入参
export interface CodeCliCoreOptions {
  // info 面板展开信号（递增触发全局强刷：配置 + 供应商 + 版本 latest）
  expandSignal: number;
}

// info 核心层返回值（全部展开面板共享的稳定数据与操作）
export interface CodeCliCore {
  // info 全量 per-tool 配置
  configs: CodeCliConfigs;
  // info 手动刷新配置（写队列排空后拉全量）
  refreshConfigs: () => Promise<void>;
  // info 写单工具配置（函数式 patch 入队串行保存）
  writeConfig: (
    toolId: string,
    patch: (prev: CodeCliToolState) => CodeCliToolState,
  ) => Promise<void>;
  // info 清空单工具配置
  clearConfig: (toolId: string) => Promise<void>;
  // info 供应商账户快照
  accounts: ProviderAccount[];
  // info 手动刷新供应商账户
  refreshProviders: () => Promise<void>;
  // info 版本状态聚合（内置 + 自定义工具）
  statuses: ReturnType<typeof useCliVersionStatuses>;
  // info 可用终端列表
  terminals: TerminalInfo[];
  // info 模型目录
  models: CodeCliModelMeta[];
  // info 生成按供应商过滤模型的函数
  makeModelFilter: (providerId: string) => (model: CodeCliModelMeta) => boolean;
  // info 模型目录加载中
  modelsLoading: boolean;
  // info 按工具协议过滤供应商（toolId 参数化，视图模型自行绑定）
  filterProviders: (toolId: string, candidate: ProviderAccount[]) => ProviderAccount[];
  // info 解析供应商/模型展示名称
  resolveProviderMeta: ProviderMetaResolver;
  // info 自定义工具列表
  customTools: CustomToolDefinition[];
  // info 自定义工具变更后刷新
  refreshBinary: () => void;
  // info 供应商摘要（Sidebar 展示）
  providerSummaries: Record<string, string>;
  // info 侧栏工具选项（内置 + 自定义行）
  sidebarTools: readonly CliToolOption[];
  // info 自定义工具增删改完成回调
  onCustomToolsChanged: () => void;
  // info 查询工具依赖者（卸载阻断预展示）
  getDependents: (toolId: string) => Promise<string[]>;
  // info 安装工具
  install: (toolId: string) => Promise<void>;
  // info 升级工具（可定向版本）
  upgrade: (toolId: string, targetVersion?: string) => Promise<void>;
  // info 卸载工具（返回是否成功）
  remove: (toolId: string) => Promise<boolean>;
  // info 安装中的工具集合
  installingTools: Set<string>;
  // info 升级中的工具集合
  upgradingTools: Set<string>;
  // info 最近一次安装/升级错误
  installError?: { toolId: string; message: string };
  // info OpenClaw gateway 控制器（单例）
  gateway: OpenClawGatewayController;
  // info DeepSeek Harness 控制器（单例，toolId 固定）
  deepSeekHarness: DeepSeekHarnessController;
  // info Hermes Dashboard 控制器（单例，toolId 固定）
  hermesDashboard: HermesDashboardController;
}

/** 编码 CLI 核心层（必须在 AntdApp 包裹内使用） */
export function useCodeCliCore({ expandSignal }: CodeCliCoreOptions): CodeCliCore {
  // info i18n 翻译函数（供应商摘要等可见文案）
  const { t } = useI18n();
  // info 配置存储（写队列 + lite 轮询）
  const { configs, refreshConfigs, writeConfig, clearConfig } = useCodeCliSettings();
  // info 供应商账户快照
  const { accounts, refresh: refreshProviders } = useOpenClawProviderAccounts();
  // info 二进制偏好查询（customTools 数据源）
  const [{ data: binaryData }, refreshBinaryRaw] = useBinaryPreferenceQuery();
  // info 自定义工具列表（稳定空数组兜底）
  const customTools = useMemo(
    () => binaryData?.data?.customTools ?? ([] as CustomToolDefinition[]),
    [binaryData],
  );
  // info 安装/升级/卸载操作
  const installKit = useCliToolInstall();
  // info 配置元信息（模型目录 + 协议过滤 + 展示名称，全局单例）
  const { models, filterProviders, makeModelFilter, resolveProviderMeta, isLoading: modelsLoading } =
    useConfigMetadata();

  // info 版本状态强刷信号（强刷 effect 内递增，透传 useCliVersionStatuses）
  const [latestRefreshSignal, setLatestRefreshSignal] = useState(0);
  // info 版本状态聚合的 toolIds（内置 + 自定义工具名）
  const toolIds = useMemo(
    () => [...CLI_TOOL_IDS, ...customTools.map((tool) => tool.name)],
    [customTools],
  );
  // info 版本状态聚合
  const statuses = useCliVersionStatuses(toolIds, configs, { refreshSignal: latestRefreshSignal });

  // info 强刷链 ref：axios-hooks fetch 每次渲染返回新引用，effect 仅按 expandSignal 驱动
  const refreshConfigsRef = useRef(refreshConfigs);
  refreshConfigsRef.current = refreshConfigs;
  const refreshProvidersRef = useRef(refreshProviders);
  refreshProvidersRef.current = refreshProviders;

  // info 面板展开信号递增（>0）时全局强刷：配置 + 供应商 + 版本 latest
  useEffect(() => {
    if (expandSignal <= 0) return;
    void refreshConfigsRef.current();
    void refreshProvidersRef.current();
    setLatestRefreshSignal((signal) => signal + 1);
  }, [expandSignal]);

  // info 自定义工具增删改完成回调
  const refreshBinary = useCallback(() => {
    void refreshBinaryRaw();
  }, [refreshBinaryRaw]);

  // info 可用终端列表
  const [terminalsRes] = useGetAvailableTerminals();
  const terminals = useMemo(
    () => terminalsRes.data?.data?.terminals ?? [],
    [terminalsRes.data],
  );

  // info 供应商摘要（全部内置工具；虚拟条目摘要文案经 i18n）
  const providerSummaries = useMemo(
    () => buildProviderSummaries({ configs, accounts, resolveProviderMeta, t }),
    [configs, accounts, resolveProviderMeta, t],
  );

  // info 侧栏工具选项（内置工具 + 自定义工具行）
  const sidebarTools = useMemo<readonly CliToolOption[]>(() => {
    const customRows = customTools.map<CliToolOption>((tool) => ({
      value: tool.name,
      label: tool.name,
      icon: CUSTOM_TOOL_ICON,
    }));
    return [...CLI_TOOLS, ...customRows];
  }, [customTools]);

  // info 依赖者查询（懒查询：视图模型挂载时按 toolId 查询）
  const [, getDependentsRaw] = useToolDependents();
  const getDependentsRawRef = useRef(getDependentsRaw);
  getDependentsRawRef.current = getDependentsRaw;
  const getDependents = useCallback(
    (toolId: string): Promise<string[]> =>
      getDependentsRawRef
        .current({ data: { name: toolId } })
        .then((res) => res.data?.data?.dependents ?? [])
        .catch(() => []),
    [],
  );

  // info DSH 工具状态（从 configs 派生，控制器启动需当前模型）
  const dshToolState = useMemo(() => readToolState(CodeCli.DEEPSEEK_HARNESS, configs), [configs]);
  // info DSH 当前供应商 id
  const dshCurrentProviderId = dshToolState.current;
  // info DSH 当前供应商配置
  const dshCurrentProviderConfig = useMemo<CliProviderConfig | null>(
    () => (dshCurrentProviderId ? dshToolState.providers[dshCurrentProviderId] ?? null : null),
    [dshToolState, dshCurrentProviderId],
  );
  // info OpenClaw gateway 控制器（单例）
  const gateway = useOpenClawGatewayController();
  // info DSH 控制器（单例，toolId 固定）
  const deepSeekHarness = useDeepSeekHarnessController({
    selectedCliTool: CodeCli.DEEPSEEK_HARNESS,
    currentProviderId: dshCurrentProviderId,
    currentProviderConfig: dshCurrentProviderConfig,
  });
  // info Hermes 控制器（单例，toolId 固定）
  const hermesDashboard = useHermesDashboardController({ selectedCliTool: CodeCli.HERMES });

  // info gateway 控制器 ref（挂载即轮询，卸载清理；控制器随渲染重建需经 ref 引用）
  const gatewayRef = useRef(gateway);
  gatewayRef.current = gateway;
  // info 核心层挂载即启动 gateway 状态轮询（多面板共享，无需按工具开关）
  useEffect(() => {
    gatewayRef.current.startPolling();
    return () => gatewayRef.current.stopPolling();
  }, []);

  return {
    configs,
    refreshConfigs,
    writeConfig,
    clearConfig,
    accounts,
    refreshProviders,
    statuses,
    terminals,
    models,
    makeModelFilter,
    modelsLoading,
    filterProviders,
    resolveProviderMeta,
    customTools,
    refreshBinary,
    providerSummaries,
    sidebarTools,
    onCustomToolsChanged: refreshBinary,
    getDependents,
    install: installKit.install,
    upgrade: installKit.upgrade,
    remove: installKit.remove,
    installingTools: installKit.installingTools,
    upgradingTools: installKit.upgradingTools,
    installError: installKit.installError,
    gateway,
    deepSeekHarness,
    hermesDashboard,
  };
}
