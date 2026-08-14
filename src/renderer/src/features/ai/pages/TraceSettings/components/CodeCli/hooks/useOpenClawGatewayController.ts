// info OpenClaw gateway 控制器（状态轮询 + 启停 + 打开控制台）
// info 复用 yuan openclaw 模块的 gateway API
import { useCallback, useEffect, useRef, useState } from 'react';
import { message } from 'antd';
import {
  useGatewayControlUi,
  useGatewayStart,
  useGatewayStatus,
  useGatewayStop,
} from '../../../../../../../features/openclaw/apis/gateway';
import type { GatewayStatus } from '../../../../../../../features/openclaw/apis/gateway';

// info 状态轮询间隔（5s）
const STATUS_POLL_MS = 5000;

/** OpenClaw gateway 控制器 */
export function useOpenClawGatewayController() {
  // info 当前状态快照
  const [status, setStatus] = useState<GatewayStatus | null>(null);
  // info gateway 启动中
  const [starting, setStarting] = useState(false);
  // info gateway 停止中
  const [stopping, setStopping] = useState(false);
  // info 控制台地址
  const [controlUrl, setControlUrl] = useState<string | null>(null);

  // info 状态查询
  const [, fetchStatus] = useGatewayStatus();
  // info 启动
  const [startRes, startGateway] = useGatewayStart();
  // info 停止
  const [stopRes, stopGateway] = useGatewayStop();
  // info 控制台 UI 信息
  const [, fetchControlUi] = useGatewayControlUi();

  // info 轮询定时器
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // info 查询 gateway 状态（手动触发一次 + 轮询共用；handler 返回状态对象本体）
  const queryStatus = useCallback(async () => {
    const res = await fetchStatus();
    setStatus(res.data ?? null);
  }, [fetchStatus]);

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
        message.success('OpenClaw 网关已启动');
        // info 立即刷新状态并确保轮询运行
        startPolling();
        void queryStatus();
      } else {
        message.error(res.data?.error ?? '启动失败');
      }
    } finally {
      setStarting(false);
    }
  }, [startGateway, startPolling, queryStatus]);

  // info 停止 gateway
  const stop = useCallback(async () => {
    setStopping(true);
    try {
      const res = await stopGateway();
      if (res.data?.success) {
        message.success('OpenClaw 网关已停止');
        // info 立即刷新状态并确保轮询运行
        startPolling();
        void queryStatus();
      } else {
        message.error(res.data?.error ?? '停止失败');
      }
    } finally {
      setStopping(false);
    }
  }, [stopGateway, startPolling, queryStatus]);

  // info 打开控制台（控制台 URL 存在时新窗口打开）
  const openDashboard = useCallback(async () => {
    try {
      const res = await fetchControlUi();
      const url = res.data?.url;
      if (url) {
        setControlUrl(url);
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        message.info('网关未运行，请先启动 OpenClaw 网关');
      }
    } catch {
      message.error('获取控制台地址失败');
    }
  }, [fetchControlUi]);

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
