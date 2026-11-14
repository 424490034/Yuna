import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import {
  Activity,
  Gauge,
  Globe2,
  RefreshCw,
  Router,
  Stethoscope,
} from 'lucide-react';
import { useLoadConfig } from '../../../../../apis/aria2/app';
import {
  useChangeGlobalOptions,
  useRestartEngine,
} from '../../../../../apis/aria2/config';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useGetNatExternalAddress,
  useRefreshNatMapping,
} from '../../../../../apis/aria2/tracker';
import { Spinner } from '../../../components/ui/Feedback';
import { useDownloadCenterNav } from '../../../providers/useDownloadCenterNav';
import { formatSpeed } from '../../Downloads/utils';
import { parseConfigNumber } from '../../Settings/utils';
import type { Aria2NatStatus } from '../../../../../../../main/utils/aria2/types/monitor';
import { DownloaderTheme } from '../../../styles/tokens';
import { DashboardTile, TileCaption, TileMetric } from './DashboardTile';
import { EngineDiagnosticsDialog } from './EngineDiagnosticsDialog';
import type { EngineDisplay } from '../hooks/useDashboardData';

/** 状态点 */
const Dot = styled.span<{ $tone: 'ok' | 'warn' | 'bad' | 'idle' }>`
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
  background: ${(props) => {
    switch (props.$tone) {
      case 'ok':
        return '#10b981';
      case 'warn':
        return '#f59e0b';
      case 'bad':
        return '#ef4444';
      default:
        return 'color-mix(in srgb, var(--dl-muted-foreground) 40%, transparent)';
    }
  }};
`;

/** 内容行 */
const Row = styled.div`
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
  padding-top: 8px;
`;

/** 指标组 */
const Metrics = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-top: auto;
  padding-top: 12px;
`;

/** 单个指标 */
const Metric = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 指标值 */
const MetricValue = styled.span`
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 图标按钮 */
const IconButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;

  &:hover {
    background: var(--dl-accent);
    color: var(--dl-foreground);
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/** 模式按钮组 */
const Modes = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: auto;
  padding-top: 12px;
`;

/** 文本链接按钮 */
const LinkButton = styled.button`
  border: none;
  background: transparent;
  color: var(--dl-focus-ring);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;
`;

/** 模式按钮 */
const ModeButton = styled.button<{ $active: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 52px;
  border: 1px solid
    ${(props) => (props.$active ? 'var(--dl-primary)' : 'var(--dl-border)')};
  border-radius: 8px;
  background: ${(props) =>
    props.$active ? 'color-mix(in srgb, var(--dl-primary) 8%, transparent)' : 'transparent'};
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;

  & > svg {
    width: 18px;
    height: 18px;
  }
`;

/** 引擎磁贴属性 */
export interface EngineTileProps {
  /** 引擎状态 */
  engine: EngineDisplay;
}

/**
 * 引擎磁贴
 * @param props 引擎属性
 * @returns 引擎磁贴
 */
export const EngineTile: React.FC<EngineTileProps> = ({ engine }: EngineTileProps) => {
  const [config] = useLoadConfig();
  const [, restartEngine] = useRestartEngine();
  const [restarting, setRestarting] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const message = useMessage();
  const tone = engine.online ? 'ok' : engine.reason ? 'bad' : 'idle';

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
              onClick={handleRestart}
            >
              <RefreshCw />
            </IconButton>
          </>
        }
      >
      <Row>
        <TileMetric>
          {engine.online ? '运行中' : '未连接'}
        </TileMetric>
        <TileCaption>
          {engine.version ? `v${engine.version.split('-')[0]}` : '—'}
        </TileCaption>
      </Row>
      <Metrics>
        <Metric>
          <TileCaption>Aria2</TileCaption>
          <MetricValue>{engine.version ? engine.version.split('-')[0] : '—'}</MetricValue>
        </Metric>
        <Metric>
          <TileCaption>RPC 端口</TileCaption>
          <MetricValue>{engine.port || String(config.data?.rpcListenPort ?? '—')}</MetricValue>
        </Metric>
        <Metric>
          <TileCaption>监听端口</TileCaption>
          <MetricValue>{String(config.data?.listenPort ?? '—')}</MetricValue>
        </Metric>
      </Metrics>
      </DashboardTile>
      <EngineDiagnosticsDialog
        open={diagnosticsOpen}
        engine={engine}
        onClose={() => setDiagnosticsOpen(false)}
      />
    </>
  );
};

/** 限速磁贴属性 */
export interface SpeedLimitTileProps {
  /** 是否启用限速模式 */
  limited: boolean;
  /** 当前全局下载限速 */
  limit: number;
  /** 切换限速 */
  onToggle: (limited: boolean) => void;
}

/**
 * 限速磁贴
 * @param props 限速属性
 * @returns 限速磁贴
 */
export const SpeedLimitTile: React.FC<SpeedLimitTileProps> = ({
  limited,
  limit,
  onToggle,
}: SpeedLimitTileProps) => {
  const { navigate } = useDownloadCenterNav();

  return (
    <DashboardTile label="限速">
      <Modes>
        <ModeButton
          type="button"
          $active={!limited}
          onClick={() => onToggle(false)}
        >
          <Gauge />
          常规
        </ModeButton>
        <ModeButton
          type="button"
          $active={limited}
          onClick={() => onToggle(true)}
        >
          <Activity />
          低速
        </ModeButton>
      </Modes>
      <Row>
        <TileCaption>
          {limited ? `生效 ${formatSpeed(limit)}` : '不限速'}
        </TileCaption>
        <LinkButton type="button" onClick={() => navigate('settings')}>
          设置
        </LinkButton>
      </Row>
    </DashboardTile>
  );
};

/** NAT 磁贴属性 */
export interface NatTileProps {
  /** NAT 状态 */
  nat: Aria2NatStatus | null;
}

/**
 * NAT 磁贴
 * @param props NAT 属性
 * @returns NAT 磁贴
 */
export const NatTile: React.FC<NatTileProps> = ({ nat }: NatTileProps) => {
  const [, refreshNat] = useRefreshNatMapping();
  const [externalResult, probeExternal] = useGetNatExternalAddress();
  const message = useMessage();
  const [refreshing, setRefreshing] = useState(false);
  const [probingExternal, setProbingExternal] = useState(false);

  // ˢ��ӳ��
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refreshNat({ data: null });
    } finally {
      setRefreshing(false);
    }
  }, [refreshNat]);

  // 检测外网地址
  const handleProbeExternal = useCallback(async () => {
    setProbingExternal(true);
    try {
      const result = await probeExternal({ data: null });
      if (result.data?.error) {
        message.error(result.data.error);
        return;
      }
      message.success(
        `外网地址：${result.data?.ip}:${result.data?.port}`,
      );
    } catch (err) {
      message.error((err as Error).message || '外网地址检测失败');
    } finally {
      setProbingExternal(false);
    }
  }, [message, probeExternal]);

  const mappedCount = useMemo(
    () => nat?.mappings?.filter((item) => item.mapped).length ?? 0,
    [nat?.mappings],
  );
  const tone = nat?.lastError ? 'bad' : mappedCount > 0 ? 'ok' : 'idle';
  const external = externalResult.data;

  return (
    <DashboardTile
      label="NAT"
      action={
        <>
          <IconButton
            type="button"
            aria-label="检测外网地址"
            disabled={probingExternal}
            aria-busy={probingExternal}
            onClick={handleProbeExternal}
          >
            {probingExternal ? <Spinner $size={14} /> : <Globe2 />}
          </IconButton>
          <IconButton
            type="button"
            aria-label="ˢ�¶˿�ӳ��"
            disabled={refreshing}
            onClick={handleRefresh}
          >
            <RefreshCw />
          </IconButton>
        </>
      }
    >
      <Row>
        <TileMetric>
          {nat?.enabled ? (mappedCount > 0 ? '已映射' : '等待映射') : '已关闭'}
        </TileMetric>
        <Dot $tone={tone} />
      </Row>
      <Metrics>
        <Metric>
          <TileCaption>BT 端口</TileCaption>
          <MetricValue>{nat?.btPort ?? '—'}</MetricValue>
        </Metric>
        <Metric>
          <TileCaption>DHT 端口</TileCaption>
          <MetricValue>{nat?.dhtPort ?? '—'}</MetricValue>
        </Metric>
        <Metric>
          <TileCaption>映射</TileCaption>
          <MetricValue>
            <Router /> {mappedCount}
          </MetricValue>
        </Metric>
      </Metrics>
      {external ? (
        <TileCaption>
          {external.error
            ? `外网检测失败：${external.error}`
            : `外网 ${external.ip}:${external.port} · ${external.elapsedMs}ms`}
        </TileCaption>
      ) : null}
      {nat?.lastError ? <TileCaption>{nat.lastError}</TileCaption> : null}
      {nat?.lastAttemptAt ? (
        <TileCaption>
          上次检查 {new Date(nat.lastAttemptAt).toLocaleTimeString()}
        </TileCaption>
      ) : null}
    </DashboardTile>
  );
};

/**
 * 限速设置 Hook
 * 复用全局配置读写，保存后同步到引擎
 * @returns 限速状态与切换方法
 */
export const useSpeedLimit = () => {
  const [configResult, fetchConfig] = useLoadConfig();
  const [, changeOptions] = useChangeGlobalOptions({ options: {} }, true);
  const [limited, setLimited] = useState(false);

  // 根据当前配置初始化限速状态
  useEffect(() => {
    const limit = parseConfigNumber(
      configResult.data?.maxOverallDownloadLimit,
    );
    setLimited(Number(limit) > 0);
  }, [configResult.data?.maxOverallDownloadLimit]);

  // 切换限速
  const toggle = useCallback(
    async (nextLimited: boolean) => {
      const limit = nextLimited ? String(1024 * 1024) : '0';
      await changeOptions({
        data: {
          options: {
            'max-overall-download-limit': limit,
            'max-overall-upload-limit': limit,
          },
        },
      });
      setLimited(nextLimited);
      await fetchConfig();
    },
    [changeOptions, fetchConfig],
  );

  return { limited, toggle, config: configResult.data };
};
