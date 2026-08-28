// info Hermes Dashboard 控制器（状态轮询 + 启停 + 系统浏览器打开 Web UI）
import { useCallback, useEffect, useState } from 'react';
import { message } from 'antd';
import { CodeCli } from '../../../../../../../../../shared/types/codeCli';
import type { HermesDashboardStatus } from '../../../../../../../../../shared/types/codeCli';
import {
  useGetHermesDashboardStatus,
  useOpenExternal,
  useStartHermesDashboard,
  useStopHermesDashboard,
} from '../../../../../../../apis/aiRuntime/codeCli';

// info 状态轮询间隔（5s）
const STATUS_POLL_MS = 5000;

// info 控制器入参
interface UseHermesDashboardControllerOptions {
  // info 当前选中的 CLI 工具
  selectedCliTool: string;
}

/** Hermes Dashboard 控制器 */
export function useHermesDashboardController({
  selectedCliTool,
}: UseHermesDashboardControllerOptions) {
  // info 是否 Hermes 工具
  const isHermes = selectedCliTool === CodeCli.HERMES;
  // info 运行状态快照
  const [status, setStatus] = useState<HermesDashboardStatus>('stopped');
  // info Web UI 地址
  const [url, setUrl] = useState<string | undefined>(undefined);
  // info 启动中（请求进行时）
  const [launching, setLaunching] = useState(false);
  // info 停止中
  const [stopping, setStopping] = useState(false);

  // info 启动 / 停止 / 状态查询 / 外部浏览器打开请求句柄
  const [, startDashboard] = useStartHermesDashboard();
  const [, stopDashboard] = useStopHermesDashboard();
  const [, fetchStatus] = useGetHermesDashboardStatus();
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

  // info 启动 Hermes Dashboard（使用 ~/.hermes 默认配置，成功后打开浏览器）
  const handleLaunch = useCallback(async () => {
    try {
      setLaunching(true);
      setStatus('starting');
      const res = await startDashboard();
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
  }, [startDashboard, openWebUi]);

  // info 停止 Hermes Dashboard
  const handleStop = useCallback(async (): Promise<boolean> => {
    try {
      setStopping(true);
      const res = await stopDashboard();
      if (!res.data?.data?.ok) {
        message.error('停止失败');
        return false;
      }
      setStatus('stopped');
      setUrl(undefined);
      message.success('Hermes Dashboard 已停止');
      return true;
    } catch {
      message.error('停止失败');
      return false;
    } finally {
      setStopping(false);
    }
  }, [stopDashboard]);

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
        message.info('Hermes Dashboard 未运行，请先启动');
        return;
      }
      setUrl(current.url);
      await openWebUi(current.url);
    } catch {
      message.error('获取 Web UI 地址失败');
    }
  }, [url, fetchStatus, openWebUi]);

  // info 选中 Hermes 时启动 5s 状态轮询，切换其他工具时停止
  useEffect(() => {
    if (!isHermes) return;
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
  }, [isHermes, fetchStatus]);

  return {
    launching: isHermes && launching,
    running: isHermes && status === 'running',
    starting: isHermes && status === 'starting',
    stopping: isHermes && stopping,
    onLaunch: handleLaunch,
    onStop: handleStop,
    onOpenWebUi: handleOpenWebUi,
  };
}
