/**
 * 执行审批对话框主组件
 * 包含3秒无操作自动确认逻辑
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { useExecApprovalStore } from '../../stores/exec-approval';
import type { ApprovalDecision } from '../../types/exec-approval';
import { isImeComposingEvent } from '../../../../utils/imeComposition';
import { approvalStyles } from './ExecApprovalStyles';

/** 自动确认超时时间 (毫秒) */
const AUTO_CONFIRM_TIMEOUT_MS = 3_000;
/** 倒计时刷新间隔 (毫秒) */
const COUNTDOWN_INTERVAL_MS = 100;

interface ExecApprovalDialogProps {
  /** 对话框是否打开 */
  open: boolean;
}

export function ExecApprovalDialog({ open }: ExecApprovalDialogProps) {
  const { queue, isProcessing, error, handleDecision, setProcessing } =
    useExecApprovalStore();

  /** 当前正在处理的审批请求 */
  const currentRequest = queue.length > 0 ? queue[0] : null;

  /** 倒计时剩余时间 (ms) */
  const [countdown, setCountdown] = useState(AUTO_CONFIRM_TIMEOUT_MS);
  /** 用户是否有交互（点击或按键） */
  const hasInteractedRef = useRef(false);
  /** 倒计时定时器引用 */
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** 自动确认定时器引用 */
  const autoConfirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  /** AbortController 用于取消自动确认 */
  const abortControllerRef = useRef<AbortController | null>(null);

  /**
   * 格式化剩余时间为可读字符串
   */
  const formattedCountdown = useMemo(() => {
    const seconds = Math.max(0, Math.ceil(countdown / 1000));
    return `${seconds}s`;
  }, [countdown]);

  /**
   * 启动倒计时和自动确认
   */
  useEffect(() => {
    if (!open || !currentRequest) {
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      if (autoConfirmTimerRef.current) {
        clearTimeout(autoConfirmTimerRef.current);
        autoConfirmTimerRef.current = null;
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      return;
    }

    // 重置状态
    hasInteractedRef.current = false;
    setCountdown(AUTO_CONFIRM_TIMEOUT_MS);

    // 创建新的 AbortController
    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    // 启动倒计时显示
    countdownTimerRef.current = setInterval(() => {
      if (abortController.signal.aborted) return;
      setCountdown((prev) => Math.max(0, prev - COUNTDOWN_INTERVAL_MS));
    }, COUNTDOWN_INTERVAL_MS);

    // 启动自动确认定时器
    autoConfirmTimerRef.current = setTimeout(() => {
      if (abortController.signal.aborted) return;
      if (!hasInteractedRef.current && currentRequest) {
        handleDecision(currentRequest.id, 'allow-once');
      }
    }, AUTO_CONFIRM_TIMEOUT_MS);

    return () => {
      abortController.abort();
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      if (autoConfirmTimerRef.current) {
        clearTimeout(autoConfirmTimerRef.current);
        autoConfirmTimerRef.current = null;
      }
    };
  }, [open, currentRequest?.id, currentRequest, handleDecision]);

  /**
   * 标记用户已交互，停止自动确认
   */
  const markInteracted = useCallback(() => {
    hasInteractedRef.current = true;
  }, []);

  /**
   * 处理审批决策
   */
  const onDecision = useCallback(
    async (decision: ApprovalDecision) => {
      markInteracted();
      if (!currentRequest || isProcessing) return;

      setProcessing(true);
      try {
        await handleDecision(currentRequest.id, decision);
      } finally {
        setProcessing(false);
      }
    },
    [
      currentRequest,
      isProcessing,
      handleDecision,
      markInteracted,
      setProcessing,
    ],
  );

  /**
   * 键盘事件处理 - ESC 拒绝
   */
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // 输入法组合期间 Esc 用于取消候选，不触发拒绝
      if (isImeComposingEvent(e)) {
        return;
      }
      if (e.key === 'Escape' && !isProcessing && currentRequest) {
        e.preventDefault();
        markInteracted();
        onDecision('deny');
      }
    },
    [isProcessing, currentRequest, onDecision, markInteracted],
  );

  if (!open || !currentRequest) return null;

  return (
    <div
      style={approvalStyles.overlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="exec-approval-title"
      aria-describedby="exec-approval-desc"
      onClick={() => {
        markInteracted();
      }}
      onMouseMove={() => {
        markInteracted();
      }}
      onKeyDown={onKeyDown}
    >
      <div style={approvalStyles.dialog} tabIndex={-1}>
        {/* 头部 */}
        <div style={approvalStyles.header}>
          <div style={approvalStyles.title}>
            <span>⚠️</span>
            <span id="exec-approval-title">执行审批</span>
            {queue.length > 1 && (
              <span style={approvalStyles.queueBadge}>
                {queue.length} pending
              </span>
            )}
          </div>
          <span
            style={{
              ...approvalStyles.countdownText,
              ...(hasInteractedRef.current
                ? {}
                : approvalStyles.countdownWarning),
            }}
          >
            {!hasInteractedRef.current
              ? `自动确认: ${formattedCountdown}`
              : `过期: ${Math.ceil((currentRequest.expiresAtMs - Date.now()) / 1000)}s`}
          </span>
        </div>

        {/* 内容区域 */}
        <div id="exec-approval-desc" style={approvalStyles.content}>
          {/* 命令显示 */}
          <div style={approvalStyles.commandBox}>{currentRequest.command}</div>

          {/* 元信息网格 */}
          <div style={approvalStyles.metaGrid}>
            <MetaItem label="Host" value={currentRequest.host} />
            <MetaItem label="Agent" value={currentRequest.agentId} />
            <MetaItem label="Security" value={currentRequest.security} />
            <MetaItem label="CWD" value={currentRequest.cwd} />
          </div>

          {/* 错误提示 */}
          {error && (
            <div
              style={{
                marginTop: '12px',
                padding: '8px 12px',
                borderRadius: '6px',
                background: 'hsl(var(--destructive) / 0.1)',
                color: 'hsl(var(--destructive))',
                fontSize: '13px',
              }}
            >
              {error}
            </div>
          )}
        </div>

        {/* 操作按钮 */}
        <div style={approvalStyles.actions}>
          {/* 左侧：自动确认提示 */}
          {!hasInteractedRef.current && countdown > 0 && (
            <div style={approvalStyles.autoConfirmHint}>
              <span>⏱️</span>
              <span>
                {countdown <= 1000
                  ? '即将自动允许...'
                  : `${Math.ceil(countdown / 1000)}s 后自动允许`}
              </span>
            </div>
          )}

          {/* 右侧：操作按钮 */}
          <div style={approvalStyles.buttonGroup}>
            <Button
              variant="default"
              size="sm"
              onClick={() => onDecision('allow-once')}
              disabled={isProcessing}
              onMouseEnter={markInteracted}
              onFocus={markInteracted}
            >
              允许一次
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onDecision('allow-always')}
              disabled={isProcessing}
              onMouseEnter={markInteracted}
              onFocus={markInteracted}
            >
              始终允许
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => onDecision('deny')}
              disabled={isProcessing}
              onMouseEnter={markInteracted}
              onFocus={markInteracted}
            >
              拒绝
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * 元信息展示项组件
 */
function MetaItem({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <div style={approvalStyles.metaItem}>
      <span style={approvalStyles.metaLabel}>{label}</span>
      <span style={approvalStyles.metaValue} title={value}>
        {value}
      </span>
    </div>
  );
}
