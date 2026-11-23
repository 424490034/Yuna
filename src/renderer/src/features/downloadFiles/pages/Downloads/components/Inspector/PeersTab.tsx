import { t } from '../../../../i18n';
import React, { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import {
  useLookupPeerGeo,
  type PeerInfo,
} from '../../../../../../apis/aria2/query';
import { useLoadPreferences } from '../../../../../../apis/aria2/app';
import { DownloaderButton } from '../../../../components/ui/Button';
import { DownloaderTheme } from '../../../../styles/tokens';
import { formatBytes, formatSpeed } from '../../utils';
import { formatPeerClient, formatPeerFlags } from '../../utils/peerClient';
import {
  PEERS_INITIAL_LIMIT,
  PEERS_LOAD_STEP,
} from './utils/limits';
import { useIncrementalLimit } from './hooks/useIncrementalLimit';
import type { PeerGeoInfo } from '../../../../../../../../main/utils/aria2/utils/peerGeo';

/** 摘要 */
const Summary = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 表格 */
const Table = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 260px;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 表头 */
const Header = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 2.2fr) 72px 96px 150px 88px 88px;
  gap: 10px;
  min-height: 34px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--dl-border);
  font-size: ${DownloaderTheme.fontSize.tiny};
  text-transform: uppercase;
  color: var(--dl-muted-foreground);
`;

/** 行 */
const Row = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 2.2fr) 72px 96px 150px 88px 88px;
  gap: 10px;
  min-height: 34px;
  padding: 8px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 40%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
  font-variant-numeric: tabular-nums;

  &:last-child {
    border-bottom: none;
  }
`;

/** 地址 */
const Address = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 状态文本 */
const Status = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 增量加载栏 */
const LoadMoreBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 空态 */
const Empty = styled.div`
  padding: 16px;
  text-align: center;
  font-size: ${DownloaderTheme.fontSize.body};
  color: var(--dl-muted-foreground);
`;

/** 节点页属性 */
export interface PeersTabProps {
  /** 节点列表 */
  peers: PeerInfo[];
}

/**
 * 检查器节点页
 * @param props 节点页属性
 * @returns 节点页元素
 */
export const PeersTab: React.FC<PeersTabProps> = ({ peers }: PeersTabProps) => {
  const [preferences] = useLoadPreferences();
  const [, lookupPeerGeo] = useLookupPeerGeo();
  const [geoMap, setGeoMap] = useState<Map<string, PeerGeoInfo>>(new Map());
  const geoEnabled = Boolean(preferences.data?.user['peer-geo-enable']);
  // 当前窗口节点，避免千级节点一次挂载
  const peerWindow = useIncrementalLimit({
    items: peers,
    initial: PEERS_INITIAL_LIMIT,
    step: PEERS_LOAD_STEP,
  });
  const ipSignature = useMemo(
    () =>
      [...new Set(peers.map((peer) => peer.ip).filter(Boolean))]
        .sort()
        .join('|'),
    [peers],
  );

  // 节点列表变化时查询地理位置
  useEffect(() => {
    if (!geoEnabled || !ipSignature) {
      setGeoMap(new Map());
      return;
    }
    let active = true;
    const ips = ipSignature.split('|');
    void lookupPeerGeo({ data: { ips: ips.slice(0, 50) } })
      .then((result) => {
        if (!active) {
          return;
        }
        const next = new Map<string, PeerGeoInfo>();
        (result.data?.results ?? []).forEach((item) => {
          next.set(item.ip, item);
        });
        setGeoMap(next);
      })
      .catch(() => {
        if (active) {
          setGeoMap(new Map());
        }
      });
    return () => {
      active = false;
    };
  }, [geoEnabled, ipSignature, lookupPeerGeo]);

  const downloadSpeed = peers.reduce(
    (sum, peer) => sum + Number(peer.downloadSpeed ?? 0),
    0,
  );
  const uploadSpeed = peers.reduce(
    (sum, peer) => sum + Number(peer.uploadSpeed ?? 0),
    0,
  );

  return (
    <>
      <Summary>
        <span>{peers.length} {t("peers")}</span>
        <span>
          ↑ {formatSpeed(uploadSpeed)} · ↓ {formatSpeed(downloadSpeed)}
        </span>
      </Summary>
      <Table>
        <Header>
          <span>{t("Peers")}</span>
          <span>{t("Region")}</span>
          <span>{t("Client")}</span>
          <span>{t("Status")}</span>
          <span>{t("Download")}</span>
          <span>{t("Upload")}</span>
        </Header>
        {peers.length === 0 ? (
          <Empty>{t("No connected peers")}</Empty>
        ) : (
          peerWindow.items.map((peer) => {
            const geo = geoMap.get(peer.ip);
            return (
              <Row key={`${peer.ip}:${peer.port}`}>
                <Address title={`${peer.ip}:${peer.port}`}>
                  {peer.ip}:{peer.port}
                </Address>
                <Address title={geo?.country || geo?.error || ''}>
                  {geo?.countryCode || '—'}
                </Address>
                <Address title={peer.peerId}>{formatPeerClient(peer.peerId)}</Address>
                <Status title={formatPeerFlags(peer)}>
                  {formatPeerFlags(peer)}
                </Status>
                <span>{formatBytes(Number(peer.downloadSpeed ?? 0))}/s</span>
                <span>{formatBytes(Number(peer.uploadSpeed ?? 0))}/s</span>
              </Row>
            );
          })
        )}
      </Table>
      {peerWindow.hasMore ? (
        <LoadMoreBar>
          <span>
            {peerWindow.items.length} / {peerWindow.total}
          </span>
          <DownloaderButton
            size="xs"
            variant="outline"
            onClick={peerWindow.loadMore}
          >
            {t("More")}
          </DownloaderButton>
        </LoadMoreBar>
      ) : null}
    </>
  );
};
