import { t } from '../../../i18n';
import React from 'react';
import {
  redactProxyUrl,
  type GetAppliedProxyResponse,
} from '../../../../../apis/aria2/proxy';
import {
  Badge,
  BadgeRow,
  RowHint,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/** 代理状态卡片属性 */
export interface ProxyStatusCardProps {
  /** 已应用代理 */
  applied?: GetAppliedProxyResponse;
}

/**
 * 代理状态卡片
 * @param props 属性
 * @returns 状态卡片
 */
export const ProxyStatusCard: React.FC<ProxyStatusCardProps> = ({
  applied,
}: ProxyStatusCardProps) => (
  <StatusCard>
    <StatusLine>
      <span>{t("Download proxy applied")}</span>
      <span>
        {applied?.snapshot
          ? applied.snapshot.downloadProxy
            ? redactProxyUrl(applied.snapshot.downloadProxy)
            : t("Direct")
          : t("Unknown (fail closed)")}
      </span>
    </StatusLine>
    <StatusLine>
      <span>{t("Apply update proxy")}</span>
      <span>{applied?.snapshot?.updateAppProxy || t("Direct")}</span>
    </StatusLine>
    <StatusLine>
      <span>{t("SOCKS5 bridge")}</span>
      <span>
        {applied?.bridge?.running
          ? `127.0.0.1:${applied.bridge.port}`
          : t("Not running")}
      </span>
    </StatusLine>
    <BadgeRow>
      <Badge $tone={applied?.capabilities.download ? 'ok' : 'warn'}>
        {t("Download")} {applied?.capabilities.download ? t("Available") : t("Unavailable")}
      </Badge>
      <Badge $tone={applied?.capabilities.updateTrackers ? 'ok' : 'warn'}>
        Tracker {applied?.capabilities.updateTrackers ? t("Available") : t("Unavailable")}
      </Badge>
      <Badge $tone={applied?.capabilities.updateApp ? 'ok' : 'warn'}>
        {t("App update")} {applied?.capabilities.updateApp ? t("Available") : t("Unavailable")}
      </Badge>
      <Badge $tone={applied?.capabilities.plugins ? 'ok' : 'warn'}>
        {t("Plugins")} {applied?.capabilities.plugins ? t("Available") : t("Unavailable")}
      </Badge>
      <Badge $tone={applied?.capabilities.pac ? 'ok' : 'warn'}>
        PAC {applied?.capabilities.pac ? t("Available") : t("Unsupported")}
      </Badge>
      <Badge $tone={applied?.capabilities.socks5 ? 'ok' : 'warn'}>
        SOCKS5 {applied?.capabilities.socks5 ? t("Available") : t("Unsupported")}
      </Badge>
    </BadgeRow>
    {applied?.capabilities.pluginsReason ? (
      <RowHint>{applied.capabilities.pluginsReason}</RowHint>
    ) : null}
    {applied?.capabilities.pacReason ? (
      <RowHint>{applied.capabilities.pacReason}</RowHint>
    ) : null}
    {applied?.failure ? (
      <>
        <StatusLine>
          <span>{t("Proxy failure")}</span>
          <span>{applied.failure.reason}</span>
        </StatusLine>
        <RowHint>
          {t("Recovery")}: {applied.failure.hint}
        </RowHint>
      </>
    ) : null}
  </StatusCard>
);
