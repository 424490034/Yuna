// info Hermes Dashboard 控制器（状态轮询 + 启停 + 系统浏览器打开 Web UI）
// info 核心层单例实例化：toolId 固定为 HERMES，轮询常驻（面板活跃期与配置轮询节奏一致）
import { useCallback, useEffect, useRef, useState } from 'react';
import { CodeCli } from '../../../../../../../../shared/types/codeCli';
import type { HermesDashboardStatus } from '../../../../../../../../shared/types/codeCli';
import {
  useGetHermesDashboardStatus,
  useOpenExternal,
  useStartHermesDashboard,
  useStopHermesDashboard,
} from '../../apis/managedServices';
import { useI18n } from '../../i18n';
import { useAntdStatic } from '../../components/settings/codeCli/useAntdStatic';

// info 状态轮询间隔（5s）
const STATUS_POLL_MS = 5000;

// info 控制器入参
interface UseHermesDashboardControllerOptions {
  // info 受管 CLI 工具 id（核心层固定传 HERMES；参数化保留工具语义）
  selectedCliTool: string;
}

/** Hermes Dashboard 控制器（必须在 AntdApp 包裹内使用） */
export function useHermesDashboardController({
  selectedCliTool,
}: UseHermesDashboardControllerOptions) {
  // info 上下文化 message 句柄（替代旧 antd 静态 message）
  const { message } = useAntdStatic();
  // info i18n 翻译函数（启停/Web UI 提示可见文案）
  const { t } = useI18n();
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

  // info message 以 ref 持有：App.useApp 句柄随渲染重建，避免回调依赖不稳定引用
  const messageRef = useRef(message);
  messageRef.current = message;

  // info 启动 / 停止 / 状态查询 / 外部浏览器打开请求句柄
  const [, startDashboard] = useStartHermesDashboard();
  const [, stopDashboard] = useStopHermesDashboard();
  const [, fetchStatus] = useGetHermesDashboardStatus();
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

  // info 启动 Hermes Dashboard（使用 ~/.hermes 默认配置，成功后打开浏览器）
  const handleLaunch = useCallback(async () => {
    try {
      setLaunching(true);
      setStatus('starting');
      const res = await startDashboard();
      const result = res.data?.data;
      if (!result?.success) {
        setStatus('error');
        messageRef.current.error(result?.message ?? t('settings.codeCli.panel.startFailed'));
        return;
      }
      if (result.url) {
        setUrl(result.url);
        setStatus('running');
        await openWebUi(result.url);
      }
    } catch {
      setStatus('error');
      messageRef.current.error(t('settings.codeCli.panel.startFailed'));
    } finally {
      setLaunching(false);
    }
  }, [startDashboard, openWebUi, t]);

  // info 停止 Hermes Dashboard
  const handleStop = useCallback(async (): Promise<boolean> => {
    try {
      setStopping(true);
      const res = await stopDashboard();
      if (!res.data?.data?.ok) {
        messageRef.current.error(t('settings.codeCli.panel.stopFailed'));
        return false;
      }
      setStatus('stopped');
      setUrl(undefined);
      messageRef.current.success(t('settings.codeCli.panel.hermesStopped'));
      return true;
    } catch {
      messageRef.current.error(t('settings.codeCli.panel.stopFailed'));
      return false;
    } finally {
      setStopping(false);
    }
  }, [stopDashboard, t]);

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
        messageRef.current.info(t('settings.codeCli.panel.hermesNotRunning'));
        return;
      }
      setUrl(current.url);
      await openWebUi(current.url);
    } catch {
      messageRef.current.error(t('settings.codeCli.panel.getWebUiUrlFailed'));
    }
  }, [url, openWebUi, t]);

  // info Hermes 工具激活期 5s 状态轮询（核心层单例常驻；fetchStatus 经 ref 调用，effect 仅按工具开关）
  useEffect(() => {
    if (!isHermes) return;
    let cancelled = false;
    const refreshStatus = async () => {
      try {
        const res = await fetchStatusRef.current();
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
  }, [isHermes]);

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

// info 控制器返回类型（核心层/视图模型引用其形状）
export type HermesDashboardController = ReturnType<typeof useHermesDashboardController>;
