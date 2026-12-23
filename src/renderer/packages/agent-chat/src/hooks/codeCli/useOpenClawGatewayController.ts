// info OpenClaw gateway 控制器（状态轮询 + 启停 + 打开控制台）
// info 核心层单例实例化：无 toolId 依赖，核心层挂载即 startPolling
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useGatewayControlUi,
  useGatewayStart,
  useGatewayStatus,
  useGatewayStop,
} from '../../apis/gateway';
import type { GatewayStatus } from '../../apis/gateway';
import { useI18n } from '../../i18n';
import { useAntdStatic } from '../../components/settings/codeCli/useAntdStatic';
import { deepEqualJson } from './store/codeCliStable';

// info 状态轮询间隔（无状态推送事件源，保留降频轮询；启停动作仍会立即刷新）
const STATUS_POLL_MS = 15000;

/** OpenClaw gateway 控制器（必须在 AntdApp 包裹内使用） */
export function useOpenClawGatewayController() {
  // info 上下文化 message 句柄（替代旧 antd 静态 message）
  const { message } = useAntdStatic();
  // info i18n 翻译函数（启停/控制台提示可见文案）
  const { t } = useI18n();
  // info 当前状态快照
  const [status, setStatus] = useState<GatewayStatus | null>(null);
  // info gateway 启动中
  const [starting, setStarting] = useState(false);
  // info gateway 停止中
  const [stopping, setStopping] = useState(false);
  // info 控制台地址
  const [controlUrl, setControlUrl] = useState<string | null>(null);

  // info message 以 ref 持有：App.useApp 句柄随渲染重建，避免回调依赖不稳定引用
  const messageRef = useRef(message);
  messageRef.current = message;

  // info 状态查询
  const [, fetchStatus] = useGatewayStatus();
  // info 启动
  const [startRes, startGateway] = useGatewayStart();
  // info 停止
  const [stopRes, stopGateway] = useGatewayStop();
  // info 控制台 UI 信息
  const [, fetchControlUi] = useGatewayControlUi();

  // info fetchStatus 以 ref 持有：useRequest 每次渲染返回新函数，避免轮询回调依赖不稳定
  const fetchStatusRef = useRef(fetchStatus);
  fetchStatusRef.current = fetchStatus;

  // info 轮询定时器
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // info 查询 gateway 状态（手动触发一次 + 轮询共用；失败静默保留旧状态）
  const queryStatus = useCallback(async () => {
    try {
      const res = await fetchStatusRef.current();
      const next = res.data ?? null;
      setStatus((prev) => (deepEqualJson(prev, next) ? prev : next));
    } catch {
      // info 查询失败静默，保留上次状态
    }
  }, []);

  // info 轮询启动：仅在首次建立轮询时立即查询一次并创建 interval（幂等，避免渲染期重复请求）
  const startPolling = useCallback(() => {
    if (!pollRef.current) {
      void queryStatus();
      pollRef.current = setInterval(() => void queryStatus(), STATUS_POLL_MS);
    }
  }, [queryStatus]);

  // info 停止轮询
  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  // info 卸载时清理轮询
  useEffect(() => stopPolling, [stopPolling]);

  // info 启动 gateway
  const start = useCallback(async () => {
    setStarting(true);
    try {
      const res = await startGateway();
      if (res.data?.success) {
        messageRef.current.success(t('settings.codeCli.panel.gatewayStarted'));
        // info 立即刷新状态并确保轮询运行
        startPolling();
        void queryStatus();
      } else {
        messageRef.current.error(res.data?.error ?? t('settings.codeCli.panel.startFailed'));
      }
    } finally {
      setStarting(false);
    }
  }, [startGateway, startPolling, queryStatus, t]);

  // info 停止 gateway
  const stop = useCallback(async () => {
    setStopping(true);
    try {
      const res = await stopGateway();
      if (res.data?.success) {
        messageRef.current.success(t('settings.codeCli.panel.gatewayStopped'));
        // info 立即刷新状态并确保轮询运行
        startPolling();
        void queryStatus();
      } else {
        messageRef.current.error(res.data?.error ?? t('settings.codeCli.panel.stopFailed'));
      }
    } finally {
      setStopping(false);
    }
  }, [stopGateway, startPolling, queryStatus, t]);

  // info 打开控制台（控制台 URL 存在时新窗口打开）
  const openDashboard = useCallback(async () => {
    try {
      const res = await fetchControlUi();
      const url = res.data?.url;
      if (url) {
        setControlUrl(url);
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        messageRef.current.info(t('settings.codeCli.panel.gatewayNotRunning'));
      }
    } catch {
      messageRef.current.error(t('settings.codeCli.panel.getControlUrlFailed'));
    }
  }, [fetchControlUi, t]);

  // info 状态：running 处于运行态；启动/停止过程视为忙碌
  const isRunning = status?.state === 'running' || status?.state === 'starting';

  return {
    status,
    controlUrl,
    starting: starting || (startRes?.loading ?? false),
    stopping: stopping || (stopRes?.loading ?? false),
    isRunning,
    // info 仅过渡态（启动/停止中）视为忙碌，稳态 running 允许停止
    busy: starting || stopping,
    start,
    stop,
    openDashboard,
    startPolling,
    stopPolling,
  };
}

// info 控制器返回类型（核心层/视图模型引用其形状）
export type OpenClawGatewayController = ReturnType<typeof useOpenClawGatewayController>;

