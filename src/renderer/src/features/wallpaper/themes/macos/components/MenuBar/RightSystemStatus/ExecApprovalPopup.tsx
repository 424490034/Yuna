/**
 * 执行审批弹出框组件
 * macOS 菜单栏风格，与 CalendarPopup 等组件互斥，优先级最高
 * 收到审批请求时自动弹出，3秒无操作自动确认
 */
import { motion, AnimatePresence } from 'framer-motion';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useMenubarPopupMutex } from '../../../hooks/useMenubarPopupMutex';
import { Button } from '../../../../../../../features/openclaw/components/ui/button';
import { useExecApprovalStore } from '../../../../../../../features/openclaw/stores/exec-approval';
import { useGatewayStore } from '../../../../../../../features/openclaw/stores/gateway';
import styled from 'styled-components';
import { ApprovalDecision } from '../../../../../../../features/openclaw/types/exec-approval';
import { useMacOSSettings } from '../../../hooks/useMacOSSettings';
import {
  isMenuBarVerticalPosition,
} from '../../../consts/menuBar';
import { useMenuBarPopupLayout } from '../useMenuBarPopupLayout';

/** 自动确认超时时间 (毫秒) */
const AUTO_CONFIRM_TIMEOUT_MS = 3_000;
/** 倒计时刷新间隔 (毫秒) */
const COUNTDOWN_INTERVAL_MS = 100;

/** 容器样式 */
const Container = styled.div`
  position: relative;
  height: auto;
`;

/** 触发按钮样式 */
const TriggerButton = styled.button<{ $hasPending: boolean }>`
  height: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  border-radius: 8px;
  transition: all 0.2s;
  font-size: 13px;
  font-weight: 500;
  color: ${({ $hasPending }) =>
    $hasPending ? 'var(--theme-accent)' : 'var(--theme-text-secondary)'};
  background: transparent;
  border: none;
  cursor: pointer;

  &:hover {
    color: var(--theme-text-primary);
    background-color: var(--theme-component-hover);
  }
`;

/** 命令显示区 */
const CommandBox = styled.div`
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--theme-component-bg);
  font-family: 'JetBrains Mono', 'Fira Code', 'Consolas', monospace;
  font-size: 12px;
  line-height: 1.6;
  color: var(--theme-text-primary);
  overflow-x: auto;
  white-space: pre-wrap;
  word-break: break-all;
  border: 1px solid var(--theme-border-primary);
`;

/** 元信息项 */
const MetaRow = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 0;
  font-size: 12px;
`;

/** 元信息标签 */
const MetaLabel = styled.span`
  color: var(--theme-text-secondary);
`;

/** 元信息值 */
const MetaValue = styled.span`
  color: var(--theme-text-primary);
  font-weight: 500;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 倒计时文字 */
const CountdownText = styled.span<{ $warning: boolean }>`
  font-size: 12px;
  color: ${({ $warning }) =>
    $warning ? 'var(--theme-accent)' : 'var(--theme-text-tertiary)'};
  font-weight: ${({ $warning }) => ($warning ? 600 : 400)};
`;

/** 操作按钮区域 */
const ActionsRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 14px;
  gap: 10px;
`;

/** 自动确认提示 */
const AutoHint = styled.span`
  font-size: 11px;
  color: var(--theme-text-tertiary);
  display: flex;
  align-items: center;
  gap: 4px;
`;

/** 按钮组 */
const ButtonGroup = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

export const ExecApprovalPopup = () => {
  /** 菜单栏互斥锁 */
  const { isOpen, open, close, popupRef } = useMenubarPopupMutex(
    'exec-approval',
    { keepOpenOnInsideClick: true },
  );
  const { menuBarPosition } = useMacOSSettings();
  const isVertical = isMenuBarVerticalPosition(menuBarPosition);
  const popupLayout = useMenuBarPopupLayout(menuBarPosition);

  /** 审批 Store */
  const {
    queue,
    isProcessing,
    handleDecision,
    setProcessing,
    setSuppressDialog,
  } = useExecApprovalStore();

  /** Gateway 状态 */
  const gatewayStatus = useGatewayStore((state) => state.status);

  /** 当前待处理请求 */
  const currentRequest = queue.length > 0 ? queue[0] : null;

  /** 倒计时剩余时间 */
  const [countdown, setCountdown] = useState(AUTO_CONFIRM_TIMEOUT_MS);
  /** 用户是否已交互 */
  const hasInteractedRef = useRef(false);
  /** 定时器引用 */
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  /** 当前请求引用（避免 useEffect 依赖） */
  const currentRequestRef = useRef(currentRequest);
  currentRequestRef.current = currentRequest;

  /** handleDecision 引用 */
  const handleDecisionRef = useRef(handleDecision);
  handleDecisionRef.current = handleDecision;

  /** 是否有待处理请求 */
  const hasPending = queue.length > 0;

  const triggerButtonStyle = useMemo(
    () =>
      isVertical
        ? {
            width: '100%',
            height: 'auto',
            flexDirection: 'column' as const,
            justifyContent: 'center',
            alignItems: 'center',
            gap: '2px',
            padding: '4px 2px',
            fontSize: '10px',
            lineHeight: '1.1',
            textAlign: 'center' as const,
          }
        : {
            flexDirection: 'row' as const,
            justifyContent: 'center',
            alignItems: 'center',
            gap: '6px',
            padding: '0 10px',
            fontSize: '13px',
            lineHeight: '1.2',
          },
    [isVertical],
  );

  const triggerLabel = useMemo(
    () =>
      isVertical
        ? hasPending
          ? `${queue.length}待审`
          : '安全'
        : hasPending
          ? `${queue.length} 待审`
          : '安全',
    [hasPending, isVertical, queue.length],
  );

  /**
   * 手动切换弹框（点击触发按钮时）
   */
  const toggle = useCallback(() => {
    if (isOpen) {
      close();
    } else {
      open();
    }
  }, [isOpen, open, close]);

  /**
   * 格式化倒计时
   */
  const formattedCountdown = useMemo(() => {
    const seconds = Math.max(0, Math.ceil(countdown / 1000));
    return `${seconds}s`;
  }, [countdown]);

  /** 是否即将自动确认 */
  const isExpiringSoon =
    countdown < 2000 && countdown > 0 && !hasInteractedRef.current;

  /**
   * 当有新请求时自动打开弹框
   */
  const prevHasPendingRef = useRef(hasPending);
  useEffect(() => {
    if (hasPending && !prevHasPendingRef.current && !isOpen) {
      open();
    }
    prevHasPendingRef.current = hasPending;
  }, [hasPending, isOpen, open]);

  /**
   * 组件挂载时重置 suppressDialog，防止异常卸载后的状态不一致
   */
  useEffect(() => {
    setSuppressDialog(false);
    return () => {
      setSuppressDialog(false);
    };
  }, [setSuppressDialog]);

  /**
   * 队列为空时关闭弹框
   */
  useEffect(() => {
    if (!hasPending && isOpen) {
      close();
    }
  }, [hasPending, isOpen, close]);

  /**
   * 菜单栏弹框打开时抑制全局 ExecApprovalDialog
   * 组件卸载时重置，防止死锁
   */
  useEffect(() => {
    setSuppressDialog(isOpen);
    return () => {
      setSuppressDialog(false);
    };
  }, [isOpen, setSuppressDialog]);

  /**
   * 启动/停止倒计时
   */
  useEffect(() => {
    if (!isOpen || !currentRequestRef.current) {
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
      return;
    }

    hasInteractedRef.current = false;
    setCountdown(AUTO_CONFIRM_TIMEOUT_MS);

    countdownTimerRef.current = setInterval(() => {
      setCountdown((prev) => {
        const next = prev - COUNTDOWN_INTERVAL_MS;
        if (next <= 0) {
          if (!hasInteractedRef.current && currentRequestRef.current) {
            handleDecisionRef.current(
              currentRequestRef.current.id,
              'allow-once',
            );
          }
          return 0;
        }
        return next;
      });
    }, COUNTDOWN_INTERVAL_MS);

    return () => {
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
    };
  }, [isOpen]);

  /**
   * 标记用户已交互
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

  /** 键盘 ESC 拒绝 */
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing && currentRequest) {
        e.preventDefault();
        markInteracted();
        onDecision('deny');
      }
    },
    [isProcessing, currentRequest, onDecision, markInteracted],
  );

  /** Gateway 未运行时不显示组件 */
  if (gatewayStatus.state !== 'running') {
    return null;
  }

  return (
    <Container ref={popupRef}>
      {/* 菜单栏触发按钮 */}
      <TriggerButton
        $hasPending={hasPending}
        onClick={toggle}
        style={triggerButtonStyle}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = 'var(--theme-text-primary)';
          e.currentTarget.style.backgroundColor =
            'var(--theme-component-hover)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = hasPending
            ? 'var(--theme-accent)'
            : 'var(--theme-text-secondary)';
          e.currentTarget.style.backgroundColor = 'transparent';
        }}
        title="openclaw 审核机制"
      >
        <span style={{ fontSize: isVertical ? '14px' : 'inherit', lineHeight: 1 }}>
          {hasPending ? '⚠️' : '🛡️'}
        </span>
        <span>{triggerLabel}</span>
      </TriggerButton>

      {/* 弹出内容 */}
      <AnimatePresence>
        {isOpen && currentRequest && (
          <>
            {/* 遮罩层 */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={popupLayout.overlayClassName}
              onClick={() => {
                markInteracted();
                close();
              }}
            />

            {/* 弹框主体 */}
            <motion.div
              initial={popupLayout.initial}
              animate={popupLayout.animate}
              exit={popupLayout.exit}
              transition={popupLayout.transition}
              className={`${popupLayout.popupClassName} w-[420px] backdrop-blur-2xl shadow-2xl border p-5`}
              style={{
                ...popupLayout.popupStyle,
                backgroundColor: 'var(--theme-glass-bg)', borderRadius: 'var(--wacos-cc-panel-radius)',
                borderColor: 'var(--theme-glass-border)',
                color: 'var(--theme-text-primary)',
              }}
              onKeyDown={onKeyDown}
              onClick={markInteracted}
              onMouseMove={markInteracted}
            >
              {/* 头部 */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '14px',
                }}
              >
                <div
                  style={{
                    fontSize: '15px',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <span>⚠️</span>
                  <span>执行审批</span>
                  {queue.length > 1 && (
                    <span
                      style={{
                        fontSize: '11px',
                        padding: '2px 8px',
                        borderRadius: '9999px',
                        background: 'var(--theme-accent)',
                        color: '#fff',
                      }}
                    >
                      {queue.length} pending
                    </span>
                  )}
                </div>

                {!hasInteractedRef.current && countdown > 0 ? (
                  <CountdownText $warning={isExpiringSoon}>
                    ⏱️ 自动确认: {formattedCountdown}
                  </CountdownText>
                ) : (
                  <CountdownText $warning={false}>
                    过期:{' '}
                    {currentRequest
                      ? Math.ceil(
                          (currentRequest.expiresAtMs - Date.now()) / 1000,
                        )
                      : 0}
                    s
                  </CountdownText>
                )}
              </div>

              {/* 命令显示 */}
              <CommandBox>{currentRequest.command}</CommandBox>

              {/* 元信息 */}
              <div
                style={{
                  marginTop: '12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                }}
              >
                {currentRequest.host && (
                  <MetaRow>
                    <MetaLabel>Host</MetaLabel>
                    <MetaValue title={currentRequest.host}>
                      {currentRequest.host}
                    </MetaValue>
                  </MetaRow>
                )}
                {currentRequest.agentId && (
                  <MetaRow>
                    <MetaLabel>Agent</MetaLabel>
                    <MetaValue title={currentRequest.agentId}>
                      {currentRequest.agentId}
                    </MetaValue>
                  </MetaRow>
                )}
                {currentRequest.security && (
                  <MetaRow>
                    <MetaLabel>Security</MetaLabel>
                    <MetaValue>{currentRequest.security}</MetaValue>
                  </MetaRow>
                )}
                {currentRequest.cwd && (
                  <MetaRow>
                    <MetaLabel>CWD</MetaLabel>
                    <MetaValue title={currentRequest.cwd}>
                      {currentRequest.cwd}
                    </MetaValue>
                  </MetaRow>
                )}
              </div>

              {/* 操作按钮 */}
              <ActionsRow>
                {!hasInteractedRef.current && countdown > 0 && (
                  <AutoHint>
                    <span>⏱️</span>
                    <span>
                      {countdown <= 1000
                        ? '即将自动允许...'
                        : `${Math.ceil(countdown / 1000)}s 后自动允许`}
                    </span>
                  </AutoHint>
                )}

                <ButtonGroup>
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
                </ButtonGroup>
              </ActionsRow>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </Container>
  );
};
