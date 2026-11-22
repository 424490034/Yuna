import { localized, t } from '../../../i18n';
import React from 'react';
import type { PairStatusResult } from '../../../../../../../main/utils/downloadBridge/types';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  Actions,
  Card,
  CardDescription,
  CardTitle,
  Hint,
  InfoRow,
  Label,
  Mono,
  PairingCode,
  StatusBadge,
  Value,
} from '../styles';
import { browserLabel, formatTime, pairPhaseText, remainingSeconds } from '../utils';

/** 配对卡片属性 */
interface PairingCardProps {
  /** 当前配对状态 */
  pair: PairStatusResult | null;
  /** 生成配对码是否加载中 */
  pairLoading: boolean;
  /** 确认操作是否加载中 */
  actionLoading: boolean;
  /** 生成配对码 */
  onStart: () => void;
  /** 批准 */
  onApprove: () => void;
  /** 拒绝 */
  onDeny: () => void;
}

/** 失败原因文案 */
const REASON_TEXT: Record<string, string> = localized({
  'invalid-code': "Incorrect pairing code",
  'code-expired': "The pairing code expired",
  'too-many-attempts': "Too many incorrect pairing attempts; generate a new code",
  denied: "Rejected the extension",
  timeout: "Pairing timed out; generate a new pairing code",
  'rate-limited': "Too many requests; please try again later",
  'origin-rejected': "Extension origin validation failed",
  'extension-rejected': "Extension identity validation failed",
  protocol: "Protocol error; please try again",
});

/**
 * 配对卡片
 * @param props 组件属性
 * @returns 配对卡片
 */
export const PairingCard: React.FC<PairingCardProps> = ({
  pair,
  pairLoading,
  actionLoading,
  onStart,
  onApprove,
  onDeny,
}: PairingCardProps) => {
  const phase = pair?.status;
  const isAwaiting = phase === 'awaiting-confirmation';
  const isPending = phase === 'pending';
  const isApproved = phase === 'approved';
  const remaining = pair && isPending ? remainingSeconds(pair.expiresAt) : 0;

  return (
    <Card>
      <CardTitle>{t("Extension pairing")}</CardTitle>
      <CardDescription>
        {t("Generate a one-time pairing code and enter it in the browser extension popup. Confirm here after the extension submits it.")}
      </CardDescription>

      {isPending && pair?.formattedCode ? (
        <>
          <PairingCode>{pair.formattedCode}</PairingCode>
          <Hint>
            {t('The pairing code expires in {0} seconds; at most {1} attempts.', {
              '0': remaining,
              '1': pair.attemptsRemaining,
            })}
          </Hint>
        </>
      ) : null}

      {isAwaiting && pair?.request ? (
        <>
          <InfoRow>
            <Label>{t("Browser")}</Label>
            <Value>{browserLabel(pair.request.browser)}</Value>
          </InfoRow>
          <InfoRow>
            <Label>{t("Extension ID")}</Label>
            <Value>
              <Mono>{pair.request.extensionId}</Mono>
            </Value>
          </InfoRow>
          <InfoRow>
            <Label>{t("Installation ID")}</Label>
            <Value>
              <Mono>{pair.request.installationId}</Mono>
            </Value>
          </InfoRow>
          <InfoRow>
            <Label>{t("Source")}</Label>
            <Value>
              <Mono>{pair.request.origin}</Mono>
            </Value>
          </InfoRow>
          <InfoRow>
            <Label>{t("Client")}</Label>
            <Value>
              <Mono>{pair.request.client?.userAgent ?? t("Unknown client")}</Mono>
            </Value>
          </InfoRow>
          <Hint>
            {t("This extension requests access to the download center. Approve only if you trust its origin.")}
          </Hint>
        </>
      ) : null}

      {isApproved && pair?.client ? (
        <>
          <InfoRow>
            <Label>{t("Status")}</Label>
            <Value>
              <StatusBadge $tone="ok">{t("Pairing complete")}</StatusBadge>
            </Value>
          </InfoRow>
          <InfoRow>
            <Label>{t("Extension ID")}</Label>
            <Value>
              <Mono>{pair.client.extensionId}</Mono>
            </Value>
          </InfoRow>
          <InfoRow>
            <Label>{t("Approved at")}</Label>
            <Value>{formatTime(pair.client.createdAt)}</Value>
          </InfoRow>
        </>
      ) : null}

      {pair && (phase === 'denied' || phase === 'expired' || phase === 'failed') ? (
        <Hint $error>
          {pairPhaseText(phase)}
          {pair.reason ? `：${REASON_TEXT[pair.reason] ?? pair.reason}` : ''}
        </Hint>
      ) : null}

      {phase === 'pending' || phase === 'awaiting-confirmation' ? (
        <Hint>
          {phase === 'pending'
            ? t("Waiting for the extension to submit the pairing code.")
            : t("Waiting for confirmation; {0} seconds remaining.", { "0": remainingSeconds(pair?.expiresAt ?? 0) })}
        </Hint>
      ) : null}

      <Actions>
        {isAwaiting ? (
          <>
            <DownloaderButton
              variant="primary"
              loading={actionLoading}
              onClick={onApprove}
            >
              {t("Allow")}
            </DownloaderButton>
            <DownloaderButton
              variant="destructive"
              disabled={actionLoading}
              onClick={onDeny}
            >
              {t("Reject")}
            </DownloaderButton>
          </>
        ) : (
          <DownloaderButton
            variant="primary"
            loading={pairLoading}
            onClick={onStart}
          >
            {isPending || isAwaiting ? t("Regenerate pairing code") : t("Generate pairing code")}
          </DownloaderButton>
        )}
      </Actions>
    </Card>
  );
};
