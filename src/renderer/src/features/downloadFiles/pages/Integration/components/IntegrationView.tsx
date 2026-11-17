import { t } from '../../../i18n';
import React from 'react';
import { PanelShell } from '../../../components/Shell/PanelShell';
import { DownloaderButton } from '../../../components/ui/Button';
import { BridgeStatusCard } from './BridgeStatusCard';
import { CliCard } from './CliCard';
import { ExtensionCaptureCard } from './ExtensionCaptureCard';
import { NativeHostCard } from './NativeHostCard';
import { PairingCard } from './PairingCard';
import { RevokeDialog } from './RevokeDialog';
import { SystemProtocolsCard } from './SystemProtocolsCard';
import { TrustedClientsCard } from './TrustedClientsCard';
import type { IntegrationViewProps } from '../types';
import { Hint, PageScroll } from '../styles';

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
  } = props;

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
          onUninstall={onUninstallNativeHost}
          onIdChange={onNativeHostIdChange}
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
          onUnregisterProtocols={onUnregisterProtocols}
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
    </PanelShell>
  );
};
