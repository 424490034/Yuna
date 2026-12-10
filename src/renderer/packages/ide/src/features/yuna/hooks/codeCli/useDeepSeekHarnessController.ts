// info DeepSeek Harness（DSH）控制器（状态订阅 + 启停 + 系统浏览器打开 Web UI）
// info 核心层单例实例化：toolId 固定为 DSH，订阅常驻（主进程状态跃迁时推送）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CodeCli,
  isApiGatewayProviderId,
  normalizeDeepSeekHarnessSettings,
  readCliGatewaySource,
} from '../../../../../../../../shared/types/codeCli';
import type {
  CliProviderConfig,
  DeepSeekHarnessStatus,
} from '../../../../../../../../shared/types/codeCli';
import {
  useGetDeepSeekHarnessStatus,
  useOpenExternal,
  useStartDeepSeekHarness,
  useStopDeepSeekHarness,
} from '../../apis/managedServices';
import { useI18n } from '../../i18n';
import { useAntdStatic } from '../../components/settings/codeCli/useAntdStatic';
import { useManagedToolStatus } from './useManagedToolStatus';

// info 控制器入参
interface UseDeepSeekHarnessControllerOptions {
  // info 受管 CLI 工具 id（核心层固定传 DSH；参数化保留工具语义）
  selectedCliTool: string;
  // info 当前启用的 provider id（网关虚拟条目判断模式）
  currentProviderId: string | null;
  // info 当前启用的 provider 配置（含 modelId 与 DSH 设置）
  currentProviderConfig: CliProviderConfig | null;
}

/** DeepSeek Harness 控制器（必须在 AntdApp 包裹内使用） */
export function useDeepSeekHarnessController({
  selectedCliTool,
  currentProviderId,
  currentProviderConfig,
}: UseDeepSeekHarnessControllerOptions) {
  // info 上下文化 message 句柄（替代旧 antd 静态 message）
  const { message } = useAntdStatic();
  // info i18n 翻译函数（启停/Web UI 提示可见文案）
  const { t } = useI18n();
  // info 是否 DSH 工具
  const isDeepSeekHarness = selectedCliTool === CodeCli.DEEPSEEK_HARNESS;
  // info 运行状态快照（主进程广播推送，取代定时轮询）
  const managedState = useManagedToolStatus({
    tool: 'deepseek-harness',
    enabled: isDeepSeekHarness,
  });
  // info 本地状态（启动/停止请求期间的主机端乐观更新，最终以广播为准）
  const [localStatus, setLocalStatus] = useState<DeepSeekHarnessStatus | null>(null);
  // info Web UI 地址
  const [localUrl, setLocalUrl] = useState<string | undefined>(undefined);
  // info 启动中（请求进行时）
  const [launching, setLaunching] = useState(false);
  // info 停止中
  const [stopping, setStopping] = useState(false);

  // info 状态与地址：本地乐观值优先，无本地值时用主进程广播
  const status = localStatus ?? managedState.status;
  const url = localUrl ?? managedState.url;

  // info message 以 ref 持有：App.useApp 句柄随渲染重建，避免回调依赖不稳定引用
  const messageRef = useRef(message);
  messageRef.current = message;

  // info DSH 运行设置（agentPreset / permissionMode，非法值回退默认）
  const settings = useMemo(
    () => normalizeDeepSeekHarnessSettings(currentProviderConfig?.config),
    [currentProviderConfig?.config],
  );
  // info 已配置网关启动引用（仅当前网关来源为 configured 且字段完整时）
  const configuredGateway = useMemo(() => {
    if (!isApiGatewayProviderId(currentProviderId ?? '')) return null;
    const config = currentProviderConfig?.config;
    if (readCliGatewaySource(config) !== 'configured') return null;
    const gatewayId =
      typeof config?.gatewayId === 'string' ? config.gatewayId : '';
    const gatewayModelId =
      typeof config?.gatewayModelId === 'string' ? config.gatewayModelId : '';
    // info 锁定供应商 id（配置时选定的「模型 · 供应商」组合，缺省按网关优先级挑选）
    const gatewayModelProviderId =
      typeof config?.gatewayModelProviderId === 'string'
        ? config.gatewayModelProviderId
        : '';
    return gatewayId && gatewayModelId
      ? {
          gatewayId,
          gatewayModelId,
          gatewayModelProviderId: gatewayModelProviderId || undefined,
        }
      : null;
  }, [currentProviderId, currentProviderConfig?.config]);

  // info 启动 / 停止 / 状态查询 / 外部浏览器打开请求句柄
  const [, startHarness] = useStartDeepSeekHarness();
  const [, stopHarness] = useStopDeepSeekHarness();
  const [, fetchStatus] = useGetDeepSeekHarnessStatus();
  const [, openExternal] = useOpenExternal();

  // info fetchStatus 以 ref 持有：useRequest 每次渲染返回新函数，避免轮询 effect 反复重启
  const fetchStatusRef = useRef(fetchStatus);
  fetchStatusRef.current = fetchStatus;

  // info 在系统默认浏览器中打开 Web UI
  const openWebUi = useCallback(
    async (webUrl: string) => {
      try {
        await openExternal({ data: { url: webUrl } });
      } catch {
        messageRef.current.error(t('settings.codeCli.panel.openWebUiFailed'));
      }
    },
    [openExternal, t],
  );

  // info 启动 DSH（校验模型 + 组装 gateway/direct 模式 + 成功后打开浏览器）
  const handleLaunch = useCallback(async () => {
    if (!currentProviderId || !currentProviderConfig?.modelId) {
      messageRef.current.error(t('settings.codeCli.panel.selectProviderFirst'));
      return;
    }
    try {
      setLaunching(true);
      setLocalStatus('starting');
      const res = await startHarness({
        data: {
          mode: isApiGatewayProviderId(currentProviderId) ? 'gateway' : 'direct',
          uniqueModelId: currentProviderConfig.modelId,
          ...(configuredGateway
            ? {
                gatewaySource: 'configured' as const,
                gatewayId: configuredGateway.gatewayId,
                gatewayModelId: configuredGateway.gatewayModelId,
                gatewayModelProviderId: configuredGateway.gatewayModelProviderId,
              }
            : {}),
          ...settings,
        },
      });
      const result = res.data?.data;
      if (!result?.success) {
        setLocalStatus('error');
        messageRef.current.error(result?.message ?? t('settings.codeCli.panel.startFailed'));
        return;
      }
      if (result.url) {
        setLocalUrl(result.url);
        setLocalStatus('running');
        await openWebUi(result.url);
      }
    } catch {
      setLocalStatus('error');
      messageRef.current.error(t('settings.codeCli.panel.startFailed'));
    } finally {
      setLaunching(false);
    }
  }, [
    currentProviderId,
    currentProviderConfig?.modelId,
    configuredGateway,
    settings,
    startHarness,
    openWebUi,
    t,
  ]);

  // info 停止 DSH
  const handleStop = useCallback(async (): Promise<boolean> => {
    try {
      setStopping(true);
      const res = await stopHarness();
      if (!res.data?.data?.ok) {
        messageRef.current.error(t('settings.codeCli.panel.stopFailed'));
        return false;
      }
      setLocalStatus('stopped');
      setLocalUrl(undefined);
      messageRef.current.success(t('settings.codeCli.panel.dshStopped'));
      return true;
    } catch {
      messageRef.current.error(t('settings.codeCli.panel.stopFailed'));
      return false;
    } finally {
      setStopping(false);
    }
  }, [stopHarness, t]);

  // info 打开 Web UI（已知地址直接打开，否则查询状态后打开）
  const handleOpenWebUi = useCallback(async () => {
    if (url) {
      await openWebUi(url);
      return;
    }
    try {
      const res = await fetchStatusRef.current();
      const current = res.data?.data;
      if (current?.status !== 'running' || !current.url) {
        messageRef.current.info(t('settings.codeCli.panel.dshNotRunning'));
        return;
      }
      setLocalUrl(current.url);
      await openWebUi(current.url);
    } catch {
      messageRef.current.error(t('settings.codeCli.panel.getWebUiUrlFailed'));
    }
  }, [url, openWebUi, t]);

  // info 工具切换时清空本地乐观状态，交回主进程广播值
  useEffect(() => {
    setLocalStatus(null);
    setLocalUrl(undefined);
  }, [selectedCliTool]);

  return {
    launching: isDeepSeekHarness && launching,
    running: isDeepSeekHarness && status === 'running',
    starting: isDeepSeekHarness && status === 'starting',
    stopping: isDeepSeekHarness && stopping,
    onLaunch: handleLaunch,
    onStop: handleStop,
    onOpenWebUi: handleOpenWebUi,
  };
}

// info 控制器返回类型（核心层/视图模型引用其形状）
export type DeepSeekHarnessController = ReturnType<typeof useDeepSeekHarnessController>;
