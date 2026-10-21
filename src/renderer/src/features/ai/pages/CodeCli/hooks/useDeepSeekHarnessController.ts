// info DeepSeek Harness（DSH）控制器（状态订阅 + 启停 + 系统浏览器打开 Web UI）
import { useCallback, useEffect, useMemo, useState } from 'react';
import { message } from 'antd';
import {
  CodeCli,
  isApiGatewayProviderId,
  normalizeDeepSeekHarnessSettings,
} from '../../../../../../../shared/types/codeCli';
import type {
  CliProviderConfig,
  DeepSeekHarnessStatus,
} from '../../../../../../../shared/types/codeCli';
import {
  useGetDeepSeekHarnessStatus,
  useOpenExternal,
  useStartDeepSeekHarness,
  useStopDeepSeekHarness,
} from '../../../../../apis/aiRuntime/codeCli';
import { useManagedToolStatus } from './useManagedToolStatus';


// info 控制器入参
interface UseDeepSeekHarnessControllerOptions {
  // info 当前选中的 CLI 工具
  selectedCliTool: string;
  // info 当前启用的 provider id（网关虚拟条目判断模式）
  currentProviderId: string | null;
  // info 当前启用的 provider 配置（含 modelId 与 DSH 设置）
  currentProviderConfig: CliProviderConfig | null;
}

/** DeepSeek Harness 控制器 */
export function useDeepSeekHarnessController({
  selectedCliTool,
  currentProviderId,
  currentProviderConfig,
}: UseDeepSeekHarnessControllerOptions) {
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
  // info 状态与地址：本地乐观值优先，无本地值时用主进程广播
  const status = localStatus ?? managedState.status;
  const url = localUrl ?? managedState.url;
  // info 启动中（请求进行时）
  const [launching, setLaunching] = useState(false);
  // info 停止中
  const [stopping, setStopping] = useState(false);

  // info DSH 运行设置（agentPreset / permissionMode，非法值回退默认）
  const settings = useMemo(
    () => normalizeDeepSeekHarnessSettings(currentProviderConfig?.config),
    [currentProviderConfig?.config],
  );

  // info 启动 / 停止 / 状态查询 / 外部浏览器打开请求句柄
  const [, startHarness] = useStartDeepSeekHarness();
  const [, stopHarness] = useStopDeepSeekHarness();
  const [, fetchStatus] = useGetDeepSeekHarnessStatus();
  const [, openExternal] = useOpenExternal();

  // info 在系统默认浏览器中打开 Web UI
  const openWebUi = useCallback(
    async (webUrl: string) => {
      try {
        await openExternal({ data: { url: webUrl } });
      } catch {
        message.error('打开 Web UI 失败');
      }
    },
    [openExternal],
  );

  // info 启动 DSH（校验模型 + 组装 gateway/direct 模式 + 成功后打开浏览器）
  const handleLaunch = useCallback(async () => {
    if (!currentProviderId || !currentProviderConfig?.modelId) {
      message.error('请先选择模型供应商');
      return;
    }
    try {
      setLaunching(true);
      setLocalStatus('starting');
      const res = await startHarness({
        data: {
          mode: isApiGatewayProviderId(currentProviderId)
            ? 'gateway'
            : 'direct',
          uniqueModelId: currentProviderConfig.modelId,
          ...settings,
        },
      });
      const result = res.data?.data;
      if (!result?.success) {
        setLocalStatus('error');
        message.error(result?.message ?? '启动失败');
        return;
      }
      if (result.url) {
        setLocalUrl(result.url);
        setLocalStatus('running');
        await openWebUi(result.url);
      }
    } catch {
      setLocalStatus('error');
      message.error('启动失败');
    } finally {
      setLaunching(false);
    }
  }, [
    currentProviderId,
    currentProviderConfig?.modelId,
    settings,
    startHarness,
    openWebUi,
  ]);

  // info 停止 DSH
  const handleStop = useCallback(async (): Promise<boolean> => {
    try {
      setStopping(true);
      const res = await stopHarness();
      if (!res.data?.data?.ok) {
        message.error('停止失败');
        return false;
      }
      setLocalStatus('stopped');
      setLocalUrl(undefined);
      message.success('DeepSeek Harness 已停止');
      return true;
    } catch {
      message.error('停止失败');
      return false;
    } finally {
      setStopping(false);
    }
  }, [stopHarness]);

  // info 打开 Web UI（已知地址直接打开，否则查询状态后打开）
  const handleOpenWebUi = useCallback(async () => {
    if (url) {
      await openWebUi(url);
      return;
    }
    try {
      const res = await fetchStatus();
      const current = res.data?.data;
      if (current?.status !== 'running' || !current.url) {
        message.info('DeepSeek Harness 未运行，请先启动');
        return;
      }
      setLocalUrl(current.url);
      await openWebUi(current.url);
    } catch {
      message.error('获取 Web UI 地址失败');
    }
  }, [url, fetchStatus, openWebUi]);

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
