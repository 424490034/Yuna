import React, { useCallback, useMemo, useState } from 'react';
import { Globe2, RefreshCw } from 'lucide-react';
import {
  useGetNatExternalAddress,
  useRefreshNatMapping,
} from '../../../../../../apis/aria2/tracker';
import { useMessage } from '../../../../../../hooks/useMessage';
import { Spinner } from '../../../../components/ui/Feedback';
import type { Aria2NatStatus } from '../../../../../../../../main/utils/aria2/types/monitor';
import { DashboardTile, TileCaption, TileMetric } from '../DashboardTile';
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
      message.error((err as Error).message || '刷新端口映射失败');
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
      message.success(`外网地址：${result.data?.ip}:${result.data?.port}`);
    } catch (err) {
      message.error((err as Error).message || '外网地址检测失败');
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
      ? '已映射'
      : '等待映射'
    : '已关闭';
  const external = externalResult.data;

  return (
    <DashboardTile
      label="NAT"
      compact={compact}
      action={
        <>
          <IconButton
            type="button"
            aria-label="检测外网地址"
            disabled={probingExternal}
            aria-busy={probingExternal}
            onClick={() => void handleProbeExternal()}
          >
            {probingExternal ? <Spinner $size={14} /> : <Globe2 />}
          </IconButton>
          <IconButton
            type="button"
            aria-label="刷新端口映射"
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
        <TileMetric $compact={compact}>{stateText}</TileMetric>
        <Dot $tone={tone} />
      </Row>
      {compact ? (
        <Row $compact>
          <TileCaption $compact title={`BT 端口 ${nat?.btPort ?? '—'}`}>
            BT {nat?.btPort ?? '—'}
          </TileCaption>
          <TileCaption $compact title={`已映射 ${mappedCount} 个端口`}>
            映射 {mappedCount}
          </TileCaption>
        </Row>
      ) : (
        <Metrics $columns={narrow ? 1 : 3}>
          <Metric>
            <SectionLabel>BT 端口</SectionLabel>
            <MetricValue title={String(nat?.btPort ?? '—')}>
              {nat?.btPort ?? '—'}
            </MetricValue>
          </Metric>
          <Metric>
            <SectionLabel>DHT 端口</SectionLabel>
            <MetricValue title={String(nat?.dhtPort ?? '—')}>
              {nat?.dhtPort ?? '—'}
            </MetricValue>
          </Metric>
          <Metric>
            <SectionLabel>映射</SectionLabel>
            <MetricValue title={`已映射 ${mappedCount} 个端口`}>
              {mappedCount}
            </MetricValue>
          </Metric>
        </Metrics>
      )}
      {detailed && external ? (
        <TileCaption
          title={
            external.error
              ? `外网检测失败：${external.error}`
              : `外网 ${external.ip}:${external.port} · ${external.elapsedMs}ms`
          }
        >
          {external.error
            ? `外网检测失败：${external.error}`
            : `外网 ${external.ip}:${external.port} · ${external.elapsedMs}ms`}
        </TileCaption>
      ) : null}
      {detailed && nat?.lastError ? (
        <TileCaption title={nat.lastError}>{nat.lastError}</TileCaption>
      ) : null}
      {detailed && nat?.lastAttemptAt ? (
        <TileCaption title={new Date(nat.lastAttemptAt).toLocaleString()}>
          上次检查 {new Date(nat.lastAttemptAt).toLocaleTimeString()}
        </TileCaption>
      ) : null}
    </DashboardTile>
  );
};
