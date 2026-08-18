// info DeepSeek Harness（DSH）控制器（状态轮询 + 启停 + 系统浏览器打开 Web UI）
// info 对齐原版 useDeepSeekHarnessController；Web UI 打开方式按用户决策走系统浏览器（经 nodeServer shell.openExternal）
import { useCallback, useEffect, useMemo, useState } from 'react';
import { message } from 'antd';
import { CodeCli, isApiGatewayProviderId, normalizeDeepSeekHarnessSettings } from '../../../../../../../../../shared/types/codeCli';
import type { CliProviderConfig, DeepSeekHarnessStatus } from '../../../../../../../../../shared/types/codeCli';
import {
  useGetDeepSeekHarnessStatus,
  useOpenExternal,
  useStartDeepSeekHarness,
  useStopDeepSeekHarness,
} from '../../../../../../../apis/aiRuntime/codeCli';

// info 状态轮询间隔（5s）
const STATUS_POLL_MS = 5000;

// info 控制器入参
interface UseDeepSeekHarnessControllerOptions {
  // info 当前选中的 CLI 工具
  selectedCliTool: CodeCli;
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
  // info 运行状态快照
  const [status, setStatus] = useState<DeepSeekHarnessStatus>('stopped');
  // info Web UI 地址
  const [url, setUrl] = useState<string | undefined>(undefined);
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
      setStatus('starting');
      const res = await startHarness({
        data: {
          mode: isApiGatewayProviderId(currentProviderId) ? 'gateway' : 'direct',
          uniqueModelId: currentProviderConfig.modelId,
          ...settings,
        },
      });
      const result = res.data?.data;
      if (!result?.success) {
        setStatus('error');
        message.error(result?.message ?? '启动失败');
        return;
      }
      if (result.url) {
        setUrl(result.url);
        setStatus('running');
        await openWebUi(result.url);
      }
    } catch {
      setStatus('error');
      message.error('启动失败');
    } finally {
      setLaunching(false);
    }
  }, [currentProviderId, currentProviderConfig?.modelId, settings, startHarness, openWebUi]);

  // info 停止 DSH
  const handleStop = useCallback(async (): Promise<boolean> => {
    try {
      setStopping(true);
      const res = await stopHarness();
      if (!res.data?.data?.ok) {
        message.error('停止失败');
        return false;
      }
      setStatus('stopped');
      setUrl(undefined);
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
      setUrl(current.url);
      await openWebUi(current.url);
    } catch {
      message.error('获取 Web UI 地址失败');
    }
  }, [url, fetchStatus, openWebUi]);

  // info 选中 DSH 时启动 5s 状态轮询，切换其他工具时停止
  useEffect(() => {
    if (!isDeepSeekHarness) return;
    let cancelled = false;
    const refreshStatus = async () => {
      try {
        const res = await fetchStatus();
        if (!cancelled && res.data?.data) {
          setStatus(res.data.data.status);
          setUrl(res.data.data.url);
        }
      } catch {
        // info 轮询失败静默，下次轮询重试
      }
    };
    void refreshStatus();
    const interval = window.setInterval(refreshStatus, STATUS_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [isDeepSeekHarness, fetchStatus]);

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
