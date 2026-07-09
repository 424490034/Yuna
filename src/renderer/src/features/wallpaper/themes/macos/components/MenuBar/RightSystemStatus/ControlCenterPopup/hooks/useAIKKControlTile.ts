import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  useAIKKDesktopHide,
  useAIKKDesktopOpen,
  useAIKKDesktopShow,
  useAIKKDesktopStatus,
  useAIKKDiagnosticStatus,
  type AIKKApiResponse,
  type AIKKDesktopStatus,
  type AIKKDesktopStatusResponse,
  type AIKKDiagnosticSnapshot,
} from '../../../../../../../../../apis/ai/aiKK';
import { useMacOSOpenClawStatus } from '../../../../../providers';
import type { AIKKControlTileModel } from '../types';

/* 解析 Agent 状态文案 */
const getAgentLabel = (diagnostic: AIKKDiagnosticSnapshot | null): string => {
  const agent = diagnostic?.agent;
  if (!agent?.agentAvailable) {
    return '不可用';
  }
  return agent.agentName || agent.effectiveAgentId || 'main';
};

/* 读取接口错误文案 */
const getResponseError = <TData,>(
  response: AIKKApiResponse<TData> | null | undefined,
): string | null => {
  if (response?.success === false) {
    return response.error;
  }
  return null;
};

/* 解析桌面窗口接口错误文案 */
const getDesktopResponseError = (
  response: AIKKDesktopStatusResponse | null | undefined,
): string | null => getResponseError(response);

/* 解析桌面窗口状态文案 */
const getDesktopLabel = (desktop: AIKKDesktopStatus | null): string => {
  if (!desktop) {
    return '未获取';
  }
  if (desktop.isVisible) {
    return '已显示';
  }
  if (desktop.config.isEnabled) {
    return '已隐藏';
  }
  return '未开启';
};

/* 使用 KK 控制中心卡片状态 */
export const useAIKKControlTile = (isOpen: boolean): AIKKControlTileModel => {
  const { gatewayLabel, gatewayError, isOpenClawRunning } =
    useMacOSOpenClawStatus();

  /* 桌面状态 */
  const [desktopStatus, setDesktopStatus] = useState<AIKKDesktopStatus | null>(
    null,
  );

  /* 诊断状态 */
  const [diagnosticStatus, setDiagnosticStatus] =
    useState<AIKKDiagnosticSnapshot | null>(null);

  /* 操作错误 */
  const [errorText, setErrorText] = useState<string | null>(null);

  /* 诊断状态请求 */
  const [{ loading: diagnosticLoading }, queryDiagnostic] =
    useAIKKDiagnosticStatus(true);

  /* 桌面状态请求 */
  const [{ loading: desktopLoading }, queryDesktopStatus] =
    useAIKKDesktopStatus(true);

  /* 打开桌面窗口请求 */
  const [{ loading: openLoading }, openDesktop] = useAIKKDesktopOpen();

  /* 显示桌面窗口请求 */
  const [{ loading: showLoading }, showDesktop] = useAIKKDesktopShow();

  /* 隐藏桌面窗口请求 */
  const [{ loading: hideLoading }, hideDesktop] = useAIKKDesktopHide();

  /* 刷新 KK 状态 */
  const refresh = useCallback(async () => {
    if (!isOpenClawRunning) {
      setDesktopStatus(null);
      setDiagnosticStatus(null);
      setErrorText(null);
      return;
    }

    const [desktopResponse, diagnosticResponse] = await Promise.all([
      queryDesktopStatus(),
      queryDiagnostic(),
    ]);

    if (desktopResponse?.data?.success) {
      setDesktopStatus(desktopResponse.data.data);
    }

    if (diagnosticResponse?.data?.success) {
      setDiagnosticStatus(diagnosticResponse.data.data);
    }

    const nextError =
      getDesktopResponseError(desktopResponse?.data) ??
      getResponseError(diagnosticResponse?.data) ??
      null;
    setErrorText(nextError);
  }, [isOpenClawRunning, queryDesktopStatus, queryDiagnostic]);

  /* 控制中心打开时刷新状态 */
  useEffect(() => {
    if (isOpen) {
      void refresh();
    }
  }, [isOpen, refresh]);

  /* 操作加载状态 */
  const loading = useMemo(() => {
    return (
      diagnosticLoading ||
      desktopLoading ||
      openLoading ||
      showLoading ||
      hideLoading
    );
  }, [desktopLoading, diagnosticLoading, hideLoading, openLoading, showLoading]);

  /* 是否已启用 KK 桌面窗口 */
  const enabled = useMemo(() => {
    return Boolean(desktopStatus?.config.isEnabled);
  }, [desktopStatus]);

  /* 是否禁用控制 */
  const disabled = useMemo(() => {
    return !isOpenClawRunning || loading;
  }, [isOpenClawRunning, loading]);

  /* 主提示文案 */
  const hintText = useMemo(() => {
    if (isOpenClawRunning) {
      return errorText;
    }
    return gatewayError ? `请先启动 OpenClaw：${gatewayError}` : '请先启动 OpenClaw';
  }, [errorText, gatewayError, isOpenClawRunning]);

  /* 开关 KK 桌面窗口 */
  const onToggle = useCallback(async () => {
    if (!isOpenClawRunning || loading) {
      return;
    }

    const response = enabled ? await hideDesktop() : await openDesktop();
    if (response?.data?.success) {
      setDesktopStatus(response.data.data);
    }
    setErrorText(getDesktopResponseError(response?.data));
  }, [enabled, hideDesktop, isOpenClawRunning, loading, openDesktop]);

  /* 显示并聚焦 KK 桌面窗口 */
  const onShow = useCallback(async () => {
    if (!isOpenClawRunning || loading) {
      return;
    }

    const response = await showDesktop();
    if (response?.data?.success) {
      setDesktopStatus(response.data.data);
    }
    setErrorText(getDesktopResponseError(response?.data));
  }, [isOpenClawRunning, loading, showDesktop]);

  return {
    enabled,
    loading,
    disabled,
    gatewayLabel,
    agentLabel: getAgentLabel(diagnosticStatus),
    desktopLabel: getDesktopLabel(desktopStatus),
    hintText,
    onToggle,
    onShow,
  };
};
