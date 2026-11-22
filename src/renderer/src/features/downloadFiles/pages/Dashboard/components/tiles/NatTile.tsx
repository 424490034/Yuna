import {
  formatLocalizedDateTime,
  formatLocalizedRelativeTime,
  t,
} from '../../../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Globe2, RefreshCw } from 'lucide-react';
import {
  useGetNatExternalAddress,
  useRefreshNatMapping,
} from '../../../../../../apis/aria2/tracker';
import { useMessage } from '../../../../../../hooks/useMessage';
import { Spinner } from '../../../../components/ui/Feedback';
import type { Aria2NatStatus } from '../../../../../../../../main/utils/aria2/types/monitor';
import { DownloaderTheme } from '../../../../styles/tokens';
import { DashboardTile, TileCaption } from '../DashboardTile';
import {
  getTileContentLevel,
  isNarrowTile,
  type DashboardTileSpan,
} from '../../constants';
import {
  Dot,
  IconButton,
  Metric,
  Metrics,
  MetricValue,
  Row,
  SectionLabel,
} from './TilePrimitives';

/** NAT 状态文字 */
const NatStateText = styled.div`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.large};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1.3;
  color: var(--dl-foreground);
`;

/** NAT 磁贴属性 */
export interface NatTileProps {
  /** NAT 状态 */
  nat: Aria2NatStatus | null;
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/**
 * NAT 磁贴
 * @param props NAT 属性
 * @returns NAT 磁贴
 */
export const NatTile: React.FC<NatTileProps> = ({
  nat,
  span,
}: NatTileProps) => {
  const [, refreshNat] = useRefreshNatMapping();
  const [externalResult, probeExternal] = useGetNatExternalAddress();
  const message = useMessage();
  const [refreshing, setRefreshing] = useState(false);
  const [probingExternal, setProbingExternal] = useState(false);
  const resolvedSpan = span ?? { w: 1, h: 1 };
  const level = getTileContentLevel(resolvedSpan);
  const compact = level === 'compact';
  const detailed = level === 'detailed';
  const narrow = isNarrowTile(resolvedSpan);

  // 刷新端口映射
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshNat({ data: null });
    } catch (err) {
      message.error((err as Error).message || t("Failed to refresh port mapping"));
    } finally {
      setRefreshing(false);
    }
  }, [message, refreshNat]);

  // 检测外网地址
  const handleProbeExternal = useCallback(async () => {
    setProbingExternal(true);
    try {
      const result = await probeExternal({ data: null });
      if (result.data?.error) {
        message.error(result.data.error);
        return;
      }
      message.success(t("External address: {0}:{1}", { "0": result.data?.ip, "1": result.data?.port }));
    } catch (err) {
      message.error((err as Error).message || t("External address detection failed"));
    } finally {
      setProbingExternal(false);
    }
  }, [message, probeExternal]);

  // 已映射端口数量
  const mappedCount = useMemo(
    () => nat?.mappings?.filter((item) => item.mapped).length ?? 0,
    [nat?.mappings],
  );
  const tone = nat?.lastError ? 'bad' : mappedCount > 0 ? 'ok' : 'idle';
  const stateText = nat?.enabled
    ? mappedCount > 0
      ? t("Mapped")
      : t("Pending mapping")
    : t("Closed");
  const external = externalResult.data;

  return (
    <DashboardTile
      label="NAT"
      compact={compact}
      action={
        <>
          <IconButton
            type="button"
            aria-label={t("Detect external address")}
            disabled={probingExternal}
            aria-busy={probingExternal}
            onClick={() => void handleProbeExternal()}
          >
            {probingExternal ? <Spinner $size={14} /> : <Globe2 />}
          </IconButton>
          <IconButton
            type="button"
            aria-label={t("Refresh port mapping")}
            disabled={refreshing}
            aria-busy={refreshing}
            onClick={() => void handleRefresh()}
          >
            <RefreshCw />
          </IconButton>
        </>
      }
    >
      <Row $compact={compact}>
        <NatStateText>{stateText}</NatStateText>
        <Dot $tone={tone} />
      </Row>
      {compact ? (
        <Row $compact>
          <TileCaption $compact title={t("BT port {0}", { "0": nat?.btPort ?? '—' })}>
            BT {nat?.btPort ?? '—'}
          </TileCaption>
          <TileCaption $compact title={t("Mapped {0} ports", { "0": mappedCount })}>
            {t("Mapping")} {mappedCount}
          </TileCaption>
        </Row>
      ) : (
        <Metrics $columns={narrow ? 1 : 3}>
          <Metric>
            <SectionLabel>{t("BT port")}</SectionLabel>
            <MetricValue title={String(nat?.btPort ?? '—')}>
              {nat?.btPort ?? '—'}
            </MetricValue>
          </Metric>
          <Metric>
            <SectionLabel>{t("DHT port")}</SectionLabel>
            <MetricValue title={String(nat?.dhtPort ?? '—')}>
              {nat?.dhtPort ?? '—'}
            </MetricValue>
          </Metric>
          <Metric>
            <SectionLabel>{t("Mapping")}</SectionLabel>
            <MetricValue title={t("Mapped {0} ports", { "0": mappedCount })}>
              {mappedCount}
            </MetricValue>
          </Metric>
        </Metrics>
      )}
      {detailed && external ? (
        <TileCaption
          title={
            external.error
              ? t("External address detection failed: {0}", { "0": external.error })
              : t("External {0}:{1} · {2}ms", { "0": external.ip, "1": external.port, "2": external.elapsedMs })
          }
        >
          {external.error
            ? t("External address detection failed: {0}", { "0": external.error })
            : t("External {0}:{1} · {2}ms", { "0": external.ip, "1": external.port, "2": external.elapsedMs })}
        </TileCaption>
      ) : null}
      {detailed && nat?.lastError ? (
        <TileCaption title={nat.lastError}>{nat.lastError}</TileCaption>
      ) : null}
      {detailed && nat?.lastAttemptAt ? (
        <TileCaption title={formatLocalizedDateTime(nat.lastAttemptAt)}>
          {t("Last checked")} {formatLocalizedRelativeTime(nat.lastAttemptAt)}
        </TileCaption>
      ) : null}
    </DashboardTile>
  );
};
