import { t } from '../../../i18n';
import React from 'react';
import type { TrustedClientInfo } from '../../../../../../../main/utils/downloadBridge/types';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  Card,
  CardDescription,
  CardTitle,
  ClientDetail,
  ClientList,
  ClientMeta,
  ClientName,
  ClientRow,
  EmptyState,
  StatusBadge,
} from '../styles';
import { browserLabel, formatTime } from '../utils';

/** 可信扩展卡片属性 */
interface TrustedClientsCardProps {
  /** 客户端列表 */
  clients: TrustedClientInfo[];
  /** 撤销加载中 */
  revokeLoading: boolean;
  /** 请求撤销 */
  onRevoke: (client: TrustedClientInfo) => void;
}

/**
 * 可信扩展列表
 * @param props 组件属性
 * @returns 列表卡片
 */
export const TrustedClientsCard: React.FC<TrustedClientsCardProps> = ({
  clients,
  revokeLoading,
  onRevoke,
}: TrustedClientsCardProps) => {
  return (
    <Card>
      <CardTitle>{t("Trusted extensions")}</CardTitle>
      <CardDescription>
        {t("Paired extensions have their own access tokens. Revoking one invalidates its token immediately and the extension must pair again.")}
      </CardDescription>
      {clients.length === 0 ? (
        <EmptyState>{t("No paired extensions")}</EmptyState>
      ) : (
        <ClientList>
          {clients.map((client) => (
            <ClientRow key={client.id}>
              <ClientMeta>
                <ClientName>
                  {client.extensionId}
                  <StatusBadge $tone={client.connected ? 'ok' : 'muted'}>
                    {client.connected ? t("Online") : t("Offline")}
                  </StatusBadge>
                </ClientName>
                <ClientDetail>
                  {browserLabel(client.browser)} {t(" · Installed")} {client.installationId}
                </ClientDetail>
                <ClientDetail>
                  {t("Last active")} {formatTime(client.lastSeenAt)} {t(" · Paired")} {formatTime(client.createdAt)}
                </ClientDetail>
              </ClientMeta>
              <DownloaderButton
                variant="destructive"
                size="xs"
                loading={revokeLoading}
                onClick={() => onRevoke(client)}
              >
                {t("Revoke")}
              </DownloaderButton>
            </ClientRow>
          ))}
        </ClientList>
      )}
    </Card>
  );
};
