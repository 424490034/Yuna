import { t } from '../../../i18n';
import { useCallback, useMemo, useState } from 'react';
import {
  useForceShutdownEngine,
  useResetRpcPort,
  useRestartEngine,
} from '../../../../../apis/aria2/config';
import { useMessage } from '../../../../../hooks/useMessage';
import type {
  DiagnosticsSessionSnapshot,
  DiagnosticsStatusSnapshot,
  DiagnosticsTrackerSnapshot,
  DiagnosticsVersionSnapshot,
  EngineDiagnosticsSnapshot,
  RecoveryAction,
  RecoveryActionItem,
} from '../types';
import { buildDiagnosticsReport } from '../utils';

/** 恢复 Hook 入参 */
interface UseEngineDiagnosticsRecoveryInput {
  /** 引擎快照 */
  engine: EngineDiagnosticsSnapshot;
  /** 引擎状态 */
  status?: DiagnosticsStatusSnapshot | null;
  /** 版本信息 */
  version?: DiagnosticsVersionSnapshot | null;
  /** 会话信息 */
  session?: DiagnosticsSessionSnapshot | null;
  /** Tracker 状态 */
  tracker?: DiagnosticsTrackerSnapshot | null;
  /** 重新加载诊断 */
  onReload: () => Promise<void>;
}

/** 恢复确认信息 */
interface RecoveryConfirmMeta {
  /** 标题 */
  title: string;
  /** 说明 */
  content: string;
  /** 是否危险操作 */
  danger: boolean;
}

/**
 * 管理引擎诊断恢复动作
 * @param input 诊断数据与刷新回调
 * @returns 恢复状态与操作
 */
export const useEngineDiagnosticsRecovery = (
  input: UseEngineDiagnosticsRecoveryInput,
) => {
  const message = useMessage();
  const [, restartEngine] = useRestartEngine();
  const [, forceShutdownEngine] = useForceShutdownEngine();
  const [, resetRpcPort] = useResetRpcPort();
  const [confirmAction, setConfirmAction] = useState<RecoveryAction | null>(
    null,
  );
  const [pendingAction, setPendingAction] = useState<RecoveryAction | null>(
    null,
  );
  const [copying, setCopying] = useState(false);

  // 是否有恢复动作执行中
  const actionBusy = pendingAction !== null;

  // 脱敏诊断报告
  const report = useMemo(
    () =>
      buildDiagnosticsReport({
        engine: input.engine,
        status: input.status,
        version: input.version,
        session: input.session,
        tracker: input.tracker,
      }),
    [input.engine, input.session, input.status, input.tracker, input.version],
  );

  // 复制诊断报告
  const handleCopyReport = useCallback(async () => {
    setCopying(true);
    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      message.success(t('Diagnostics report copied'));
    } catch {
      message.error(t('Failed to copy diagnostics report'));
    } finally {
      setCopying(false);
    }
  }, [message, report]);

  // 执行确认后的恢复动作
  const handleConfirmRecovery = useCallback(async () => {
    if (!confirmAction) {
      return;
    }
    const action = confirmAction;
    setPendingAction(action);
    try {
      if (action === 'restart') {
        await restartEngine({ data: null });
        message.success(t('Download engine restarted'));
      } else if (action === 'forceStop') {
        await forceShutdownEngine({ data: null });
        message.success(t('Stopped'));
      } else {
        const response = await resetRpcPort({ data: null });
        const { port, restarted } = response.data;
        const portMessage = t('RPC port {0}', { 0: port });
        message.success(
          restarted
            ? `${portMessage}. ${t('Download engine restarted')}`
            : `${portMessage}. ${t('Restart download engine')}`,
        );
      }
      await input.onReload();
    } catch (error) {
      message.error(
        (error as Error).message || t('Engine recovery failed'),
      );
    } finally {
      setPendingAction(null);
      setConfirmAction(null);
    }
  }, [
    confirmAction,
    forceShutdownEngine,
    input,
    message,
    resetRpcPort,
    restartEngine,
  ]);

  // 确认框内容
  const confirmMeta = useMemo<RecoveryConfirmMeta | null>(() => {
    if (confirmAction === 'restart') {
      return {
        title: t('Restart download engine'),
        content: t(
          'Restarting the download engine interrupts active downloads. Continue?',
        ),
        danger: false,
      };
    }
    if (confirmAction === 'forceStop') {
      return {
        title: t('Force stop engine'),
        content: t(
          'Force stopping interrupts active downloads and may discard progress. Continue?',
        ),
        danger: true,
      };
    }
    if (confirmAction === 'resetPort') {
      return {
        title: t('Restore default RPC port'),
        content: t(
          'Restoring the default RPC port restarts the engine and interrupts active downloads. Continue?',
        ),
        danger: true,
      };
    }
    return null;
  }, [confirmAction]);

  // 恢复操作按钮
  const recoveryActions = useMemo<RecoveryActionItem[]>(
    () => [
      {
        key: 'restart',
        label: t('Restart download engine'),
        loading: pendingAction === 'restart',
        disabled: actionBusy,
      },
      {
        key: 'forceStop',
        label: t('Force stop engine'),
        loading: pendingAction === 'forceStop',
        disabled: actionBusy || !input.engine.isRunning,
      },
      {
        key: 'resetPort',
        label: t('Restore default RPC port'),
        loading: pendingAction === 'resetPort',
        disabled: actionBusy,
      },
    ],
    [actionBusy, input.engine.isRunning, pendingAction],
  );

  return {
    actionBusy,
    copying,
    confirmAction,
    confirmMeta,
    recoveryActions,
    setConfirmAction,
    handleCopyReport,
    handleConfirmRecovery,
  };
};
