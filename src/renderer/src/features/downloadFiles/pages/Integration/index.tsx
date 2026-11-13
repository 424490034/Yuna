import React from 'react';
import { useDownloadCenterNav } from '../../providers/useDownloadCenterNav';
import { IntegrationView } from './components/IntegrationView';
import { useCliIntegration } from './hooks/useCliIntegration';
import { useIntegrationController } from './hooks/useIntegrationController';

/**
 * 扩展集成页面
 * @returns 页面元素
 */
export const IntegrationPage: React.FC = () => {
  const { wnapp } = useDownloadCenterNav();
  const controller = useIntegrationController();
  const cliIntegration = useCliIntegration();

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
      onOpenProtocolSettings={cliIntegration.openProtocolSettings}
    />
  );
};
