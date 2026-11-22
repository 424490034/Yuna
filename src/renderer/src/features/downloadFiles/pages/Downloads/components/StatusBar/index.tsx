import { t } from '../../../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import { ChevronUp } from 'lucide-react';
import { useResizeDetector } from 'react-resize-detector';
import { DownloaderPopover } from '../../../../components/ui/Menu';
import { EngineDiagnosticsDialog } from '../../../../components/EngineDiagnosticsDialog';
import { useSpeedLimit } from '../../../Dashboard/hooks/useSpeedLimit';
import { formatBytes } from '../../utils';
import { EngineBadge, ENGINE_TEXT } from './EngineBadge';
import { NatBadge, NAT_TEXT } from './NatBadge';
import { SpeedLimitBadge } from './SpeedLimitBadge';
import {
  BadgeGroup,
  BadgeGroupEnd,
  CompactRow,
  PopoverContent,
  PopoverLabel,
  PopoverRow,
  SpeedText,
  StatusBarRoot,
  SummaryTrigger,
} from './styles';
import { TransferSpeedBadge } from './TransferSpeedBadge';
import { useStatusBarSources } from './useStatusBarSources';
import type { SpeedLimitControl, StatusBarSources } from './types';

/** 折叠宽度阈值 */
const COMPACT_WIDTH = 640;

/**
 * 格式化速度摘要
 * @param value 字节/秒
 * @returns 文本
 */
const formatRate = (value: number | null): string => {
  if (value === null) {
    return t("Unknown");
  }
  return value <= 0 ? '0 B/s' : `${formatBytes(value, 1)}/s`;
};

/** 状态栏视图属性 */
export interface StatusBarViewProps {
  /** 数据源 */
  sources: StatusBarSources;
  /** 是否折叠为 Popover */
  compact: boolean;
  /** 宽度测量容器引用 */
  containerRef?: React.Ref<HTMLDivElement>;
  /** 打开限速控制 */
  onOpenSpeedLimit?: () => void;
  /** 限速档位控制 */
  speedLimit?: SpeedLimitControl;
  /** 打开引擎诊断 */
  onOpenEngineDiagnostics?: () => void;
}

/**
 * 状态栏视图
 * @param props 视图属性
 * @returns 状态栏元素
 */
export const StatusBarView: React.FC<StatusBarViewProps> = ({
  sources,
  compact,
  containerRef,
  onOpenSpeedLimit,
  speedLimit,
  onOpenEngineDiagnostics,
}: StatusBarViewProps) => {
  if (!compact) {
    return (
      <StatusBarRoot ref={containerRef} data-testid="downloads-status-bar">
        <BadgeGroup>
          <SpeedLimitBadge
            downloadLimit={speedLimit?.downloadLimit ?? sources.downloadLimit}
            uploadLimit={speedLimit?.uploadLimit ?? sources.uploadLimit}
            onOpen={onOpenSpeedLimit}
            mode={speedLimit?.mode}
            pendingMode={speedLimit?.pendingMode}
            error={speedLimit?.error}
            onSelectMode={speedLimit?.onSelectMode}
          />
          <TransferSpeedBadge
            downloadSpeed={sources.downloadSpeed}
            uploadSpeed={sources.uploadSpeed}
          />
        </BadgeGroup>
        <BadgeGroupEnd>
          <NatBadge status={sources.nat} />
          <EngineBadge
            status={sources.engine}
            onOpen={onOpenEngineDiagnostics}
          />
        </BadgeGroupEnd>
      </StatusBarRoot>
    );
  }

  return (
    <StatusBarRoot ref={containerRef} data-testid="downloads-status-bar">
      <CompactRow>
        <DownloaderPopover
          align="start"
          trigger={
            <SummaryTrigger
              type="button"
              aria-label={t("Download status details")}
              title={t("Download status details")}
            >
              <SpeedText>↓ {formatRate(sources.downloadSpeed)}</SpeedText>
              <span>{NAT_TEXT[sources.nat]}</span>
              <span>{ENGINE_TEXT[sources.engine]}</span>
              <ChevronUp aria-hidden="true" />
            </SummaryTrigger>
          }
          content={
            <PopoverContent>
              <PopoverRow>
                <PopoverLabel>{t("Transfer speed")}</PopoverLabel>
                <TransferSpeedBadge
                  downloadSpeed={sources.downloadSpeed}
                  uploadSpeed={sources.uploadSpeed}
                />
              </PopoverRow>
              <PopoverRow>
                <PopoverLabel>{t("Download limit")}</PopoverLabel>
                <SpeedLimitBadge
                  downloadLimit={
                    speedLimit?.downloadLimit ?? sources.downloadLimit
                  }
                  uploadLimit={speedLimit?.uploadLimit ?? sources.uploadLimit}
                  onOpen={onOpenSpeedLimit}
                  mode={speedLimit?.mode}
                  pendingMode={speedLimit?.pendingMode}
                  error={speedLimit?.error}
                  onSelectMode={speedLimit?.onSelectMode}
                />
              </PopoverRow>
              <PopoverRow>
                <PopoverLabel>NAT</PopoverLabel>
                <NatBadge status={sources.nat} />
              </PopoverRow>
              <PopoverRow>
                <PopoverLabel>{t("Engine")}</PopoverLabel>
                <EngineBadge
                  status={sources.engine}
                  onOpen={onOpenEngineDiagnostics}
                />
              </PopoverRow>
            </PopoverContent>
          }
        />
      </CompactRow>
    </StatusBarRoot>
  );
};

/**
 * 下载中心全局状态栏
 * 读取真实速度、限速、NAT 与引擎状态，窄屏折叠为 Popover
 * @returns 状态栏元素
 */
export const StatusBar: React.FC = () => {
  const sources = useStatusBarSources();
  const { ref, width } = useResizeDetector();
  const {
    turtle,
    pendingMode,
    error,
    ready,
    downloadLimit,
    uploadLimit,
    setMode,
  } = useSpeedLimit();
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const compact = typeof width === 'number' && width > 0 && width < COMPACT_WIDTH;

  // 限速档位控制
  const speedLimit = useMemo<SpeedLimitControl>(
    () => ({
      mode: turtle,
      pendingMode,
      error,
      downloadLimit: ready ? downloadLimit : null,
      uploadLimit: ready ? uploadLimit : null,
      onSelectMode: setMode,
    }),
    [
      downloadLimit,
      error,
      pendingMode,
      ready,
      setMode,
      turtle,
      uploadLimit,
    ],
  );

  // 打开引擎诊断
  const handleOpenEngineDiagnostics = useCallback(() => {
    setDiagnosticsOpen(true);
  }, []);

  // 关闭引擎诊断
  const handleCloseDiagnostics = useCallback(() => {
    setDiagnosticsOpen(false);
  }, []);

  // 引擎诊断快照
  const engine = useMemo(() => sources.engineDetail, [sources.engineDetail]);

  return (
    <>
      <StatusBarView
        sources={sources}
        compact={compact}
        containerRef={ref}
        speedLimit={speedLimit}
        onOpenEngineDiagnostics={handleOpenEngineDiagnostics}
      />
      <EngineDiagnosticsDialog
        open={diagnosticsOpen}
        onClose={handleCloseDiagnostics}
        engine={engine}
      />
    </>
  );
};
