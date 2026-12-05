// info 编码 CLI 核心层 Provider：承载全部共享 hooks，把稳定切片发布到 store
// info 面板子树只通过 store 选择器订阅，Provider 自身重渲染不连带工具面板重渲染
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CodeCli } from '../../../../../../../../../shared/types/codeCli';
import type { TerminalInfo } from '../../../../../../../../../shared/types/codeCli';
import type { CustomToolDefinition } from '../../../../../../../../../shared/types/binary';
import { useGetAvailableTerminals } from '../../../apis/codeCli';
import { useBinaryPreferenceQuery, useToolDependents } from '../../../apis/binary';
import { useI18n } from '../../../i18n';
import { CLI_TOOLS, CLI_TOOL_IDS, CUSTOM_TOOL_ICON } from '../../../components/settings/codeCli/cliTools';
import { buildProviderSummaries, readToolState } from '../panel/useCliPanelPure';
import { useCodeCliSettings } from '../useCodeCliSettings';
import { useOpenClawProviderAccounts } from '../useOpenClawProviderAccounts';
import { useCliVersionStatuses } from '../useCliVersionStatuses';
import { useCliToolInstall } from '../useCliToolInstall';
import { useConfigMetadata } from '../useConfigMetadata';
import { useDeepSeekHarnessController } from '../useDeepSeekHarnessController';
import { useHermesDashboardController } from '../useHermesDashboardController';
import { useOpenClawGatewayController } from '../useOpenClawGatewayController';
import type { CliToolOption } from '../types';
import { createCodeCliStore, type CodeCliStore } from './codeCliStore';
import type {
  CodeCliActions,
  CodeCliGatewaySlice,
  CodeCliManagedSlice,
  CodeCliMetaSlice,
  CodeCliSnapshot,
} from './codeCliStoreTypes';
import { CodeCliStoreProvider } from './codeCliStoreHooks';

// info Provider 入参
interface CodeCliCoreProviderProps {
  // info 面板展开信号（递增触发全局强刷）
  expandSignal: number;
  // info 面板子树
  children: ReactNode;
}

/** 编码 CLI 核心层 Provider（必须在 AntdApp + I18nProvider 内使用） */
export function CodeCliCoreProvider({ expandSignal, children }: CodeCliCoreProviderProps) {
  // info 可见文案
  const { t } = useI18n();
  // info 配置存储（写队列 + 事件驱动 lite 刷新）
  const { configs, refreshConfigs, writeConfig, clearConfig } = useCodeCliSettings();
  // info 供应商账户
  const { accounts, refresh: refreshProviders } = useOpenClawProviderAccounts();
  // info 二进制偏好（自定义工具数据源）
  const [{ data: binaryData }, refreshBinaryRaw] = useBinaryPreferenceQuery();
  // info 自定义工具列表（稳定空数组兜底）
  const customTools = useMemo<CustomToolDefinition[]>(
    () => binaryData?.data?.customTools ?? [],
    [binaryData],
  );
  // info 安装/升级/卸载操作
  const installKit = useCliToolInstall();
  // info 模型目录与协议过滤
  const { models, filterProviders, makeModelFilter, resolveProviderMeta, isLoading: modelsLoading } =
    useConfigMetadata();
  // info 版本强刷信号
  const [latestRefreshSignal, setLatestRefreshSignal] = useState(0);
  // info 版本状态聚合工具 id（内置 + 自定义）
  const toolIds = useMemo(
    () => [...CLI_TOOL_IDS, ...customTools.map((tool) => tool.name)],
    [customTools],
  );
  // info 版本状态聚合
  const statuses = useCliVersionStatuses(toolIds, configs, { refreshSignal: latestRefreshSignal });
  // info 终端列表
  const [terminalsRes] = useGetAvailableTerminals();
  const terminals = useMemo<TerminalInfo[]>(
    () => terminalsRes.data?.data?.terminals ?? [],
    [terminalsRes.data],
  );
  // info DSH 当前 provider（启动前置校验）
  const dshToolState = useMemo(() => readToolState(CodeCli.DEEPSEEK_HARNESS, configs), [configs]);
  const dshCurrentProviderId = dshToolState.current;
  const dshCurrentProviderConfig = useMemo(
    () => (dshCurrentProviderId ? dshToolState.providers[dshCurrentProviderId] ?? null : null),
    [dshToolState, dshCurrentProviderId],
  );
  // info 控制器（gateway / DSH / Hermes）
  const gateway = useOpenClawGatewayController();
  const deepSeekHarness = useDeepSeekHarnessController({
    selectedCliTool: CodeCli.DEEPSEEK_HARNESS,
    currentProviderId: dshCurrentProviderId,
    currentProviderConfig: dshCurrentProviderConfig,
  });
  const hermesDashboard = useHermesDashboardController({ selectedCliTool: CodeCli.HERMES });
  // info 依赖者查询
  const [, getDependentsRaw] = useToolDependents();

  // info 最新实现引用（稳定 actions 内部读取）
  const latestRef = useRef({
    writeConfig,
    clearConfig,
    refreshConfigs,
    refreshProviders,
    install: installKit.install,
    upgrade: installKit.upgrade,
    remove: installKit.remove,
    getDependentsRaw,
    refreshBinaryRaw,
    gateway,
    dsh: deepSeekHarness,
    hermes: hermesDashboard,
  });
  latestRef.current = {
    writeConfig,
    clearConfig,
    refreshConfigs,
    refreshProviders,
    install: installKit.install,
    upgrade: installKit.upgrade,
    remove: installKit.remove,
    getDependentsRaw,
    refreshBinaryRaw,
    gateway,
    dsh: deepSeekHarness,
    hermes: hermesDashboard,
  };

  // info 全局稳定操作集（只创建一次）
  const actionsRef = useRef<CodeCliActions | null>(null);
  if (!actionsRef.current) {
    actionsRef.current = {
      writeConfig: (toolId, patch) => latestRef.current.writeConfig(toolId, patch),
      clearConfig: (toolId) => latestRef.current.clearConfig(toolId),
      refreshConfigs: () => latestRef.current.refreshConfigs(),
      refreshProviders: () => latestRef.current.refreshProviders(),
      install: (toolId) => latestRef.current.install(toolId),
      upgrade: (toolId, targetVersion) => latestRef.current.upgrade(toolId, targetVersion),
      remove: (toolId) => latestRef.current.remove(toolId),
      getDependents: (toolId) =>
        latestRef.current
          .getDependentsRaw({ data: { name: toolId } })
          .then((res) => res.data?.data?.dependents ?? [])
          .catch(() => []),
      gatewayStart: () => latestRef.current.gateway.start(),
      gatewayStop: () => latestRef.current.gateway.stop(),
      gatewayOpenDashboard: () => latestRef.current.gateway.openDashboard(),
      dshLaunch: () => latestRef.current.dsh.onLaunch(),
      dshStop: () => latestRef.current.dsh.onStop(),
      dshOpenWebUi: () => latestRef.current.dsh.onOpenWebUi(),
      hermesLaunch: () => latestRef.current.hermes.onLaunch(),
      hermesStop: () => latestRef.current.hermes.onStop(),
      hermesOpenWebUi: () => latestRef.current.hermes.onOpenWebUi(),
      refreshBinary: () => latestRef.current.refreshBinaryRaw(),
      onCustomToolsChanged: () => latestRef.current.refreshBinaryRaw(),
    };
  }
  const actions = actionsRef.current;

  // info 展开信号强刷：合并连续展开（250ms 窗口）后只刷新一次配置 + 供应商 + 版本
  const refreshRef = useRef({ refreshConfigs, refreshProviders });
  refreshRef.current = { refreshConfigs, refreshProviders };
  useEffect(() => {
    if (expandSignal <= 0) return undefined;
    const timer = window.setTimeout(() => {
      void refreshRef.current.refreshConfigs();
      void refreshRef.current.refreshProviders();
      setLatestRefreshSignal((signal) => signal + 1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [expandSignal]);

  // info gateway 状态轮询常驻（面板卸载即停）
  const gatewayRef = useRef(gateway);
  gatewayRef.current = gateway;
  useEffect(() => {
    gatewayRef.current.startPolling();
    return () => gatewayRef.current.stopPolling();
  }, []);

  // info store 单例
  const storeRef = useRef<CodeCliStore | null>(null);
  if (!storeRef.current) storeRef.current = createCodeCliStore();
  const store = storeRef.current;

  // info 派生切片
  const sidebarTools = useMemo<readonly CliToolOption[]>(() => {
    const customRows = customTools.map<CliToolOption>((tool) => ({
      value: tool.name,
      label: tool.name,
      icon: CUSTOM_TOOL_ICON,
    }));
    return [...CLI_TOOLS, ...customRows];
  }, [customTools]);
  const providerSummaries = useMemo(
    () => buildProviderSummaries({ configs, accounts, resolveProviderMeta, t }),
    [configs, accounts, resolveProviderMeta, t],
  );
  const meta = useMemo<CodeCliMetaSlice>(
    () => ({ models, modelsLoading, terminals, filterProviders, makeModelFilter, resolveProviderMeta }),
    [models, modelsLoading, terminals, filterProviders, makeModelFilter, resolveProviderMeta],
  );
  const gatewaySlice = useMemo<CodeCliGatewaySlice>(
    () => ({
      isRunning: gateway.isRunning,
      busy: gateway.busy,
      openDashboard: actions.gatewayOpenDashboard,
    }),
    [gateway.isRunning, gateway.busy, actions],
  );
  const dshSlice = useMemo<CodeCliManagedSlice>(
    () => ({
      launching: deepSeekHarness.launching,
      running: deepSeekHarness.running,
      starting: deepSeekHarness.starting,
      stopping: deepSeekHarness.stopping,
      onLaunch: actions.dshLaunch,
      onStop: actions.dshStop,
      onOpenWebUi: actions.dshOpenWebUi,
    }),
    [deepSeekHarness, actions],
  );
  const hermesSlice = useMemo<CodeCliManagedSlice>(
    () => ({
      launching: hermesDashboard.launching,
      running: hermesDashboard.running,
      starting: hermesDashboard.starting,
      stopping: hermesDashboard.stopping,
      onLaunch: actions.hermesLaunch,
      onStop: actions.hermesStop,
      onOpenWebUi: actions.hermesOpenWebUi,
    }),
    [hermesDashboard, actions],
  );

  // info 发布快照（渲染期写入稳定切片，布局阶段通知订阅者）
  const snapshot: CodeCliSnapshot = {
    configs,
    accounts,
    statuses,
    installing: installKit.installingTools,
    upgrading: installKit.upgradingTools,
    installError: installKit.installError,
    customTools,
    meta,
    gateway: gatewaySlice,
    dsh: dshSlice,
    hermes: hermesSlice,
    sidebarTools,
    providerSummaries,
    actions,
  };
  const changedRef = useRef(false);
  changedRef.current = store.publish(snapshot) || changedRef.current;
  useLayoutEffect(() => {
    if (changedRef.current) {
      changedRef.current = false;
      store.notify();
    }
  });

  return <CodeCliStoreProvider store={store}>{children}</CodeCliStoreProvider>;
}

