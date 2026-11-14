import { t } from '../../../i18n';
import React, { useCallback, useEffect, useState } from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import {
  useGetNatExternalAddress,
  useGetNatStatus,
} from '../../../../../apis/aria2/tracker';
import { useGetNatCapabilities } from '../../../../../apis/aria2/nat';
import type { Aria2ExternalAddressResult } from '../../../../../apis/aria2/tracker';
import {
  Actions,
  Badge,
  BadgeRow,
  PanelSection,
  PanelTitle,
  RowHint,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/**
 * 网络状态概览
 * 在通用网络设置上方展示 NAT 映射与外网地址状态
 */
export const NetworkStatusPanel: React.FC = () => {
  const [statusResult, refetchStatus] = useGetNatStatus(true);
  const [capabilitiesResult] = useGetNatCapabilities();
  const [externalResult, probeExternal] = useGetNatExternalAddress();
  const [external, setExternal] = useState<Aria2ExternalAddressResult | null>(
    null,
  );

  // 首次读取 NAT 状态
  useEffect(() => {
    void refetchStatus();
  }, [refetchStatus]);

  // 检测外网地址
  const handleProbe = useCallback(async () => {
    const response = await probeExternal({ data: null });
    setExternal(response.data ?? null);
  }, [probeExternal]);

  const status = statusResult.data;
  const capabilities = capabilitiesResult.data;

  return (
    <PanelSection>
      <PanelTitle>{t("Network status")}</PanelTitle>
      <StatusCard>
        {statusResult.loading && !status ? (
          <StatusLine>
            <span>
              <Spinner $size={14} /> {t("Loading NAT status...")}
            </span>
          </StatusLine>
        ) : null}
        <StatusLine>
          <span>{t("Port mapping")}</span>
          <span>{status?.enabled ? t("Enabled") : t("Not enabled")}</span>
        </StatusLine>
        <StatusLine>
          <span>{t("BT / DHT ports")}</span>
          <span>
            {status?.btPort ?? '—'} / {status?.dhtPort ?? '—'}
          </span>
        </StatusLine>
        <StatusLine>
          <span>{t("Mapping status")}</span>
          <span>
            {(status?.mappings ?? [])
              .map((item) => t("{0}:{1}", { "0": item.port, "1": item.mapped ? t("Mapped") : t("Not mapped") }))
              .join(', ') || '—'}
          </span>
        </StatusLine>
        <StatusLine>
          <span>{t("Protocol / TTL")}</span>
          <span>
            {status?.preferredProtocol ?? 'auto'} /{' '}
            {status?.mappingTtl ?? 1200}s
          </span>
        </StatusLine>
        <StatusLine>
          <span>{t("Recent error")}</span>
          <span>{status?.lastError || '—'}</span>
        </StatusLine>
        {external ? (
          <StatusLine>
            <span>{t("External address")}</span>
            <span>
              {external.ip
                ? t("{0}:{1}", { "0": external.ip, "1": external.port })
                : external.error || '—'}
            </span>
          </StatusLine>
        ) : null}
        <BadgeRow>
          {capabilities ? (
            <>
              <Badge $tone={capabilities.upnp ? 'ok' : 'warn'}>
                UPnP {capabilities.upnp ? t("Available") : t("Unavailable")}
              </Badge>
              <Badge $tone={capabilities.natpmp ? 'ok' : 'warn'}>
                NAT-PMP {capabilities.natpmp ? t("Available") : t("Unavailable")}
              </Badge>
              <Badge $tone={capabilities.pcp ? 'ok' : 'warn'}>
                PCP {capabilities.pcp ? t("Available") : t("Unavailable")}
              </Badge>
            </>
          ) : null}
        </BadgeRow>
        <RowHint>
          {t("Privacy: external address detection only contacts configured STUN servers and never uploads tasks or peer information.")}
        </RowHint>
      </StatusCard>
      <Actions>
        <DownloaderButton
          variant="outline"
          loading={externalResult.loading}
          onClick={() => void handleProbe()}
        >
          {t("Detect external address")}
        </DownloaderButton>
      </Actions>
    </PanelSection>
  );
};
