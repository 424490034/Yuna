import { t } from '../../../i18n';
import React, { useCallback, useState } from 'react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { PanelShell } from '../../../components/Shell/PanelShell';
import { DownloaderButton } from '../../../components/ui/Button';
import { BridgeStatusCard } from './BridgeStatusCard';
import { CliCard } from './CliCard';
import { DesktopIntegrationCard } from './DesktopIntegrationCard';
import { ExtensionCaptureCard } from './ExtensionCaptureCard';
import { NativeHostCard } from './NativeHostCard';
import { PairingCard } from './PairingCard';
import { RevokeDialog } from './RevokeDialog';
import { SystemProtocolsCard } from './SystemProtocolsCard';
import { TrustedClientsCard } from './TrustedClientsCard';
import type { IntegrationViewProps } from '../types';
import { Hint, PageScroll } from '../styles';
import { resolveConfirmContent, type ConfirmAction } from './confirmContent';

/**
 * 扩展集成视图
 * @param props 组件属性
 * @returns 页面内容
 */
export const IntegrationView: React.FC<IntegrationViewProps> = (
  props: IntegrationViewProps,
) => {
  const {
    health,
    clients,
    loading,
    pairLoading,
    pairActionLoading,
    revokeLoading,
    pair,
    revokeTarget,
    message,
    messageError,
    onRefresh,
    onStartPair,
    onApprove,
    onDeny,
    onRequestRevoke,
    onCancelRevoke,
    onConfirmRevoke,
    containerId,
    cliIntegration,
    cliIntegrationLoading,
    cliIntegrationAction,
    onRefreshCliIntegration,
    onCopyCliCommand,
    onOpenCliFolder,
    onCopyExtensionPath,
    onOpenExtensionFolder,
    onInstallExtension,
    onOpenProtocolSettings,
    onPrepareManifest,
    onCopyExtensionId,
    onApplyDetectedIds,
    onOpenExtensionStore,
    onRepairProtocols,
    onUnregisterProtocols,
    nativeHost,
    nativeHostLoading,
    nativeHostInstallLoading,
    nativeHostUninstallLoading,
    nativeHostIds,
    nativeHostMessage,
    onRefreshNativeHost,
    onInstallNativeHost,
    onUninstallNativeHost,
    onNativeHostIdChange,
    desktopIntegration,
    desktopIntegrationLoading,
    desktopIntegrationInstallLoading,
    desktopIntegrationUninstallLoading,
    desktopIntegrationMessage,
    onRefreshDesktopIntegration,
    onInstallDesktopIntegration,
    onUninstallDesktopIntegration,
  } = props;
  // 待确认的危险操作
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);

  // 请求卸载原生消息主机
  const requestNativeUninstall = useCallback(() => {
    setConfirmAction('native-host');
  }, []);

  // 请求卸载 Linux 桌面集成
  const requestDesktopUninstall = useCallback(() => {
    setConfirmAction('desktop-integration');
  }, []);

  // 请求取消协议注册
  const requestProtocolUnregister = useCallback(() => {
    setConfirmAction('protocols');
  }, []);

  // 确认标题
  const confirmTitle =
    confirmAction === 'native-host'
      ? t('Uninstall host')
      : confirmAction === 'desktop-integration'
        ? t('Uninstall desktop integration')
        : t('Unregister protocols');

  // 确认文案
  const confirmContent = resolveConfirmContent(confirmAction);

  // 危险操作是否处理中
  const confirmLoading =
    confirmAction === 'native-host'
      ? nativeHostUninstallLoading
      : confirmAction === 'desktop-integration'
        ? desktopIntegrationUninstallLoading
        : cliIntegrationAction === 'unregister-protocols';

  // 确认执行危险操作
  const handleConfirm = useCallback(() => {
    if (confirmAction === 'native-host') {
      onUninstallNativeHost();
    } else if (confirmAction === 'desktop-integration') {
      onUninstallDesktopIntegration();
    } else if (confirmAction === 'protocols') {
      onUnregisterProtocols?.();
    }
    setConfirmAction(null);
  }, [
    confirmAction,
    onUninstallDesktopIntegration,
    onUninstallNativeHost,
    onUnregisterProtocols,
  ]);

  return (
    <PanelShell
      title={t("Extension integration")}
      actions={
        <DownloaderButton loading={loading} onClick={onRefresh}>
          {t("Refresh")}
        </DownloaderButton>
      }
    >
      <PageScroll>
        <ExtensionCaptureCard
          info={cliIntegration?.extension ?? null}
          pendingAction={cliIntegrationAction}
          clients={clients}
          onCopyPath={onCopyExtensionPath}
          onOpenFolder={onOpenExtensionFolder}
          onInstallExtension={onInstallExtension}
          onPrepareManifest={onPrepareManifest}
          onCopyExtensionId={onCopyExtensionId}
          onApplyDetectedIds={onApplyDetectedIds}
          onOpenStore={onOpenExtensionStore}
        />

        <NativeHostCard
          status={nativeHost}
          ids={nativeHostIds}
          loading={nativeHostLoading}
          installLoading={nativeHostInstallLoading}
          uninstallLoading={nativeHostUninstallLoading}
          message={nativeHostMessage}
          onRefresh={onRefreshNativeHost}
          onInstall={onInstallNativeHost}
          onUninstall={requestNativeUninstall}
          onIdChange={onNativeHostIdChange}
        />

        <DesktopIntegrationCard
          status={desktopIntegration}
          loading={desktopIntegrationLoading}
          installLoading={desktopIntegrationInstallLoading}
          uninstallLoading={desktopIntegrationUninstallLoading}
          message={desktopIntegrationMessage}
          onRefresh={onRefreshDesktopIntegration}
          onInstall={onInstallDesktopIntegration}
          onUninstall={requestDesktopUninstall}
        />

        <CliCard
          info={cliIntegration?.cli ?? null}
          loading={cliIntegrationLoading}
          pendingAction={cliIntegrationAction}
          onRefresh={onRefreshCliIntegration}
          onCopyCommand={onCopyCliCommand}
          onOpenFolder={onOpenCliFolder}
        />

        <SystemProtocolsCard
          info={cliIntegration?.protocols ?? null}
          loading={cliIntegrationLoading}
          pendingAction={cliIntegrationAction}
          onRefresh={onRefreshCliIntegration}
          onOpenSettings={onOpenProtocolSettings}
          onRepairProtocols={onRepairProtocols}
          onUnregisterProtocols={
            onUnregisterProtocols ? requestProtocolUnregister : undefined
          }
        />

        <BridgeStatusCard health={health} />

        <PairingCard
          pair={pair}
          pairLoading={pairLoading}
          actionLoading={pairActionLoading}
          onStart={onStartPair}
          onApprove={onApprove}
          onDeny={onDeny}
        />

        <TrustedClientsCard
          clients={clients}
          revokeLoading={revokeLoading}
          onRevoke={onRequestRevoke}
        />

        {message ? <Hint $error={messageError}>{message}</Hint> : null}
      </PageScroll>

      <RevokeDialog
        client={revokeTarget}
        loading={revokeLoading}
        containerId={containerId}
        onCancel={onCancelRevoke}
        onConfirm={onConfirmRevoke}
      />
      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmTitle}
        content={confirmContent}
        danger
        loading={confirmLoading}
        onConfirm={handleConfirm}
        onCancel={() => {
          if (!confirmLoading) {
            setConfirmAction(null);
          }
        }}
      />
    </PanelShell>
  );
};
