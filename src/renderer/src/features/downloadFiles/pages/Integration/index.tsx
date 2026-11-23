import React from 'react';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { IntegrationView } from './components/IntegrationView';
import { useCliIntegration } from './hooks/useCliIntegration';
import { useDesktopIntegration } from './hooks/useDesktopIntegration';
import { useIntegrationController } from './hooks/useIntegrationController';
import { useNativeHost } from './hooks/useNativeHost';

/**
 * 扩展集成页面
 * @returns 页面元素
 */
export const IntegrationPage: React.FC = () => {
  const { wnapp } = useDownloadCenterNav();
  const controller = useIntegrationController();
  const cliIntegration = useCliIntegration();
  const nativeHost = useNativeHost(controller.clients);
  const desktopIntegration = useDesktopIntegration(
    nativeHost.ids,
    nativeHost.refresh,
  );

  return (
    <IntegrationView
      health={controller.health}
      clients={controller.clients}
      loading={controller.loading}
      pairLoading={controller.pairLoading}
      pairActionLoading={controller.pairActionLoading}
      revokeLoading={controller.revokeLoading}
      pair={controller.pair}
      revokeTarget={controller.revokeTarget}
      message={controller.message}
      messageError={controller.messageError}
      onRefresh={controller.refresh}
      onStartPair={controller.startPair}
      onApprove={controller.approve}
      onDeny={controller.deny}
      onRequestRevoke={controller.requestRevoke}
      onCancelRevoke={controller.cancelRevoke}
      onConfirmRevoke={controller.confirmRevoke}
      containerId={`${wnapp.icon}App`}
      cliIntegration={cliIntegration.info}
      cliIntegrationLoading={cliIntegration.loading}
      cliIntegrationAction={cliIntegration.pendingAction}
      onRefreshCliIntegration={cliIntegration.refresh}
      onCopyCliCommand={cliIntegration.copyCliCommand}
      onOpenCliFolder={cliIntegration.openCliFolder}
      onCopyExtensionPath={cliIntegration.copyExtensionPath}
      onOpenExtensionFolder={cliIntegration.openExtensionFolder}
      onInstallExtension={cliIntegration.installExtension}
      onOpenProtocolSettings={cliIntegration.openProtocolSettings}
      onPrepareManifest={cliIntegration.prepareManifest}
      onCopyExtensionId={cliIntegration.copyExtensionId}
      onApplyDetectedIds={nativeHost.applyDetectedIds}
      onOpenExtensionStore={cliIntegration.openStore}
      onRepairProtocols={cliIntegration.repairProtocols}
      onUnregisterProtocols={cliIntegration.unregisterProtocols}
      nativeHost={nativeHost.status}
      nativeHostLoading={nativeHost.loading}
      nativeHostInstallLoading={nativeHost.installLoading}
      nativeHostUninstallLoading={nativeHost.uninstallLoading}
      nativeHostIds={nativeHost.ids}
      nativeHostMessage={nativeHost.message}
      onRefreshNativeHost={nativeHost.refresh}
      onInstallNativeHost={nativeHost.install}
      onUninstallNativeHost={nativeHost.uninstall}
      onNativeHostIdChange={nativeHost.setBrowserIds}
      desktopIntegration={desktopIntegration.status}
      desktopIntegrationLoading={desktopIntegration.loading}
      desktopIntegrationInstallLoading={desktopIntegration.installLoading}
      desktopIntegrationUninstallLoading={desktopIntegration.uninstallLoading}
      desktopIntegrationMessage={desktopIntegration.message}
      onRefreshDesktopIntegration={desktopIntegration.refresh}
      onInstallDesktopIntegration={desktopIntegration.install}
      onUninstallDesktopIntegration={desktopIntegration.uninstall}
    />
  );
};
