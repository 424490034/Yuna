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
      <CardTitle>可信扩展</CardTitle>
      <CardDescription>
        已配对的扩展拥有独立访问令牌。撤销后令牌立即失效，扩展需要重新配对。
      </CardDescription>
      {clients.length === 0 ? (
        <EmptyState>暂无已配对的扩展</EmptyState>
      ) : (
        <ClientList>
          {clients.map((client) => (
            <ClientRow key={client.id}>
              <ClientMeta>
                <ClientName>
                  {client.extensionId}
                  <StatusBadge $tone={client.connected ? 'ok' : 'muted'}>
                    {client.connected ? '在线' : '离线'}
                  </StatusBadge>
                </ClientName>
                <ClientDetail>
                  {browserLabel(client.browser)} · 安装 {client.installationId}
                </ClientDetail>
                <ClientDetail>
                  最近活跃 {formatTime(client.lastSeenAt)} · 配对 {formatTime(client.createdAt)}
                </ClientDetail>
              </ClientMeta>
              <DownloaderButton
                variant="destructive"
                size="xs"
                loading={revokeLoading}
                onClick={() => onRevoke(client)}
              >
                撤销
              </DownloaderButton>
            </ClientRow>
          ))}
        </ClientList>
      )}
    </Card>
  );
};
