import { t } from '../../../i18n';
import React from 'react';
import { PanelShell } from '../../../components/Shell/PanelShell';
import { DownloaderButton } from '../../../components/ui/Button';
import { BridgeStatusCard } from './BridgeStatusCard';
import { PairingCard } from './PairingCard';
import { RevokeDialog } from './RevokeDialog';
import { TrustedClientsCard } from './TrustedClientsCard';
import type { IntegrationViewProps } from '../types';
import {
  Card,
  CardDescription,
  CardTitle,
  Hint,
  PageScroll,
  Steps,
} from '../styles';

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
        <Card>
          <CardTitle>{t("Browser download capture")}</CardTitle>
          <CardDescription>
            {t(
              'After installing the browser extension, right-click links or native browser downloads are handed to the download center. The extension holds only a local loopback token; cookies and tokens are never written to logs.',
            )}
          </CardDescription>
          <Steps>
            <li>{t("Load the matching browser manifest from resources/download-extension.")}</li>
            <li>{t("Generate a pairing code below and enter it in the extension popup.")}</li>
            <li>{t("Check the extension details and click \"Allow\" to trust it.")}</li>
            <li>{t("Grant cookie access in the extension as needed and enable automatic capture.")}</li>
          </Steps>
        </Card>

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
