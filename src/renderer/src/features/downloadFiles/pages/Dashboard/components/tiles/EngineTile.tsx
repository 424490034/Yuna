import React, { useCallback, useState } from 'react';
import { RefreshCw, Stethoscope } from 'lucide-react';
import { useLoadConfig } from '../../../../../../apis/aria2/app';
import { useRestartEngine } from '../../../../../../apis/aria2/config';
import { useMessage } from '../../../../../../hooks/useMessage';
import { DashboardTile, TileCaption, TileMetric } from '../DashboardTile';
import { EngineDiagnosticsDialog } from '../EngineDiagnosticsDialog';
import type { EngineDisplay } from '../../hooks/useDashboardData';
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

/** 引擎磁贴属性 */
export interface EngineTileProps {
  /** 引擎状态 */
  engine: EngineDisplay;
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/**
 * 引擎磁贴
 * @param props 引擎属性
 * @returns 引擎磁贴
 */
export const EngineTile: React.FC<EngineTileProps> = ({
  engine,
  span,
}: EngineTileProps) => {
  const [config] = useLoadConfig();
  const [, restartEngine] = useRestartEngine();
  const [restarting, setRestarting] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const message = useMessage();
  const resolvedSpan = span ?? { w: 1, h: 1 };
  const level = getTileContentLevel(resolvedSpan);
  const compact = level === 'compact';
  const detailed = level === 'detailed';
  const narrow = isNarrowTile(resolvedSpan);

  // 引擎状态文案
  const stateText = engine.online
    ? '运行中'
    : engine.isRunning
      ? '连接中'
      : engine.reason
        ? '异常'
        : '未运行';
  const tone = engine.online
    ? 'ok'
    : engine.isRunning
      ? 'warn'
      : engine.reason
        ? 'bad'
        : 'idle';
  const shortVersion = engine.version ? engine.version.split('-')[0] : '—';
  const rpcPort = engine.port || Number(config.data?.rpcListenPort ?? 0);
  const listenPort = Number(config.data?.listenPort ?? 0);

  // 重启引擎
  const handleRestart = useCallback(async () => {
    setRestarting(true);
    try {
      await restartEngine({ data: null });
      message.success('下载引擎已重启');
    } catch (err) {
      message.error((err as Error).message || '引擎重启失败');
    } finally {
      setRestarting(false);
    }
  }, [message, restartEngine]);

  return (
    <>
      <DashboardTile
        label="引擎"
        compact={compact}
        action={
          <>
            <Dot $tone={tone} />
            <IconButton
              type="button"
              aria-label="引擎诊断"
              onClick={() => setDiagnosticsOpen(true)}
            >
              <Stethoscope />
            </IconButton>
            <IconButton
              type="button"
              aria-label="重启下载引擎"
              disabled={restarting}
              aria-busy={restarting}
              onClick={handleRestart}
            >
              <RefreshCw />
            </IconButton>
          </>
        }
      >
        <Row $compact={compact}>
          <TileMetric $compact={compact}>{stateText}</TileMetric>
          <TileCaption $compact={compact} title={engine.version || '未知版本'}>
            {shortVersion === '—' ? '—' : `v${shortVersion}`}
          </TileCaption>
        </Row>
        {compact ? (
          <Row $compact>
            <SectionLabel>RPC</SectionLabel>
            <TileCaption $compact title={`RPC 端口 ${rpcPort || '—'}`}>
              {rpcPort || '—'}
            </TileCaption>
          </Row>
        ) : (
          <Metrics $columns={narrow ? 1 : 3} $compact={false}>
            <Metric>
              <SectionLabel>Aria2</SectionLabel>
              <MetricValue title={engine.version || '—'}>
                {shortVersion}
              </MetricValue>
            </Metric>
            <Metric>
              <SectionLabel>RPC 端口</SectionLabel>
              <MetricValue title={String(rpcPort || '—')}>
                {rpcPort || '—'}
              </MetricValue>
            </Metric>
            <Metric>
              <SectionLabel>监听端口</SectionLabel>
              <MetricValue title={String(listenPort || '—')}>
                {listenPort || '—'}
              </MetricValue>
            </Metric>
          </Metrics>
        )}
        {detailed && engine.reason ? (
          <TileCaption title={engine.reason}>{engine.reason}</TileCaption>
        ) : null}
        {detailed && engine.pid ? (
          <TileCaption title={`进程 PID ${engine.pid}`}>
            进程 PID {engine.pid}
          </TileCaption>
        ) : null}
      </DashboardTile>
      <EngineDiagnosticsDialog
        open={diagnosticsOpen}
        engine={engine}
        onClose={() => setDiagnosticsOpen(false)}
      />
    </>
  );
};
