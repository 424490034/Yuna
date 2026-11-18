import { t } from '../../i18n';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal } from 'antd';
import { RefreshCw } from 'lucide-react';
import { useWindowWrapperConfigContext } from '../../../../providers/windowWrapperConfig';
import {
  useGetEngineStatus,
  useGetSessionInfo,
  useGetVersion,
} from '../../../../apis/aria2/config';
import { useGetTrackerState } from '../../../../apis/aria2/tracker';
import { useMessage } from '../../../../hooks/useMessage';
import { ConfirmDialog } from '../ConfirmDialog';
import { DownloaderButton } from '../ui/Button';
import { Alert, Spinner } from '../ui/Feedback';
import { Body, Footer } from './styles';
import { DiagnosticsSections } from './components/DiagnosticsSections';
import { RecoverySection } from './components/RecoverySection';
import { useEngineDiagnosticsRecovery } from './hooks/useEngineDiagnosticsRecovery';
import { resolveErrorMessage } from './utils';
import type { EngineDiagnosticsDialogProps } from './types';

export type {
  EngineDiagnosticsDialogProps,
  EngineDiagnosticsSnapshot,
} from './types';

/**
 * 引擎诊断对话框
 * 展示进程、RPC、版本、会话与 Tracker 状态，并提供恢复动作
 * @param props 对话框属性
 * @returns 诊断对话框
 */
export const EngineDiagnosticsDialog: React.FC<
  EngineDiagnosticsDialogProps
> = ({ open, onClose, engine }: EngineDiagnosticsDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const [versionResult, fetchVersion] = useGetVersion(true);
  const [sessionResult, fetchSession] = useGetSessionInfo();
  const [statusResult, fetchStatus] = useGetEngineStatus(true);
  const [trackerResult, fetchTracker] = useGetTrackerState(true);
  const [refreshing, setRefreshing] = useState(false);

  // 重新加载全部诊断数据
  const handleReload = useCallback(async () => {
    await Promise.all([
      fetchVersion({ data: null }),
      fetchSession({ data: null }),
      fetchStatus({ data: null }),
      fetchTracker({ data: null }),
    ]);
  }, [fetchSession, fetchStatus, fetchTracker, fetchVersion]);

  // 打开时刷新诊断
  useEffect(() => {
    if (!open) {
      return;
    }
    void fetchVersion({ data: null });
    void fetchSession({ data: null });
    void fetchStatus({ data: null });
    void fetchTracker({ data: null });
  }, [fetchSession, fetchStatus, fetchTracker, fetchVersion, open]);

  // 汇总失败文案
  const errorMessage = useMemo(
    () =>
      [
        statusResult.error,
        versionResult.error,
        trackerResult.error,
        sessionResult.error,
      ]
        .map(resolveErrorMessage)
        .find((value) => value !== null) ?? null,
    [
      sessionResult.error,
      statusResult.error,
      trackerResult.error,
      versionResult.error,
    ],
  );

  // 手动刷新
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await handleReload();
      message.success(t('Diagnostics refreshed'));
    } catch (error) {
      message.error(
        (error as Error).message || t('Failed to refresh diagnostics'),
      );
    } finally {
      setRefreshing(false);
    }
  }, [handleReload, message]);

  const status = statusResult.data;
  const version = versionResult.data;
  const tracker = trackerResult.data;
  const loading =
    Boolean(versionResult.loading) ||
    Boolean(statusResult.loading) ||
    Boolean(trackerResult.loading) ||
    Boolean(sessionResult.loading);

  // 恢复动作状态
  const recovery = useEngineDiagnosticsRecovery({
    engine,
    status,
    version,
    session: sessionResult.data,
    tracker,
    onReload: handleReload,
  });

  return (
    <>
      <Modal
        open={open}
        onCancel={onClose}
        footer={null}
        title={t('Engine diagnostics')}
        width="min(640px, calc(100% - 24px))"
        centered
        destroyOnHidden
        className="dl-add-task-modal"
        getContainer={() =>
          containerId
            ? (document.getElementById(containerId) as HTMLElement)
            : document.body
        }
      >
        <Body>
          {errorMessage ? (
            <Alert $tone="error" role="alert">
              {errorMessage}
            </Alert>
          ) : null}
          {loading ? (
            <div>
              <Spinner $size={14} /> {t('Loading diagnostics...')}
            </div>
          ) : null}
          <DiagnosticsSections
            engine={engine}
            status={status}
            version={version}
            session={sessionResult.data}
            tracker={tracker}
          />
          <RecoverySection
            actions={recovery.recoveryActions}
            copying={recovery.copying}
            actionBusy={recovery.actionBusy}
            onAction={recovery.setConfirmAction}
            onCopy={() => void recovery.handleCopyReport()}
          />
        </Body>
        <Footer>
          <DownloaderButton size="sm" variant="outline" onClick={onClose}>
            {t('Close')}
          </DownloaderButton>
          <DownloaderButton
            size="sm"
            variant="primary"
            loading={refreshing}
            disabled={recovery.actionBusy || recovery.copying}
            aria-busy={refreshing}
            onClick={() => void handleRefresh()}
          >
            <RefreshCw /> {t('Refresh')}
          </DownloaderButton>
        </Footer>
      </Modal>
      <ConfirmDialog
        open={Boolean(recovery.confirmMeta)}
        title={recovery.confirmMeta?.title ?? ''}
        content={recovery.confirmMeta?.content ?? null}
        danger={recovery.confirmMeta?.danger ?? false}
        loading={recovery.actionBusy}
        onConfirm={() => void recovery.handleConfirmRecovery()}
        onCancel={() => {
          if (!recovery.actionBusy) {
            recovery.setConfirmAction(null);
          }
        }}
      />
    </>
  );
};
