import { t } from '../../../../i18n';
import React, { useCallback, useRef, useState } from 'react';
import styled from 'styled-components';
import { Activity, Gauge, Sparkles } from 'lucide-react';
import type { TurtleState } from '../../../../../../apis/aria2/speedLimit';
import { useDownloadCenterNav } from '../../../../providers/useDownloadCenterNav';
import { Spinner } from '../../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../../styles/tokens';
import { formatSpeed } from '../../../Downloads/utils';
import { DashboardTile, TileCaption } from '../DashboardTile';
import {
  DEFAULT_SPEED_LIMIT_BYTES,
  getTileContentLevel,
  isNarrowTile,
  type DashboardTileSpan,
} from '../../constants';
import {
  LinkButton,
  Metric,
  Metrics,
  MetricValue,
  ModeButton,
  Modes,
  Row,
  SectionLabel,
} from './TilePrimitives';

/** 错误提示 */
const ErrorText = styled.span`
  margin-top: 4px;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-destructive);
`;

/** 限速磁贴属性 */
export interface SpeedLimitTileProps {
  /** 是否启用限速模式 */
  limited: boolean;
  /** 当前全局下载限速 */
  downloadLimit: number;
  /** 当前全局上传限速 */
  uploadLimit: number;
  /** 切换限速 */
  onToggle: (limited: boolean) => void | Promise<void>;
  /** 切换低速模式档位 */
  onSelectMode?: (mode: TurtleState) => void | Promise<void>;
  /** 低速模式状态 */
  turtle?: TurtleState;
  /** 生效原因 */
  reason?: string;
  /** 父级处理中的模式 */
  pendingMode?: TurtleState | null;
  /** 父级错误信息 */
  error?: string | null;
  /** 磁贴占位 */
  span?: DashboardTileSpan;
}

/**
 * 限速磁贴
 * @param props 限速属性
 * @returns 限速磁贴
 */
export const SpeedLimitTile: React.FC<SpeedLimitTileProps> = ({
  limited,
  downloadLimit,
  uploadLimit,
  onToggle,
  onSelectMode,
  turtle,
  reason,
  pendingMode,
  error,
  span,
}: SpeedLimitTileProps) => {
  const { navigate } = useDownloadCenterNav();
  const [localPendingMode, setLocalPendingMode] = useState<TurtleState | null>(
    null,
  );
  const [localError, setLocalError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const resolvedSpan = span ?? { w: 1, h: 1 };
  const level = getTileContentLevel(resolvedSpan);
  const compact = level === 'compact';
  const detailed = level === 'detailed';
  const narrow = isNarrowTile(resolvedSpan);
  const currentMode: TurtleState = turtle ?? (limited ? 'on' : 'off');
  const activePending = pendingMode ?? localPendingMode;
  const displayedError = error ?? localError;
  const showAuto = Boolean(onSelectMode);
  const effectiveDownload = downloadLimit || DEFAULT_SPEED_LIMIT_BYTES;
  const effectiveUpload = uploadLimit || DEFAULT_SPEED_LIMIT_BYTES;

  // 切换限速模式
  const handleSelect = useCallback(
    async (mode: TurtleState) => {
      if (busyRef.current || mode === currentMode) {
        return;
      }
      busyRef.current = true;
      setLocalPendingMode(mode);
      setLocalError(null);
      try {
        if (onSelectMode) {
          await onSelectMode(mode);
        } else {
          await onToggle(mode === 'on');
        }
      } catch (err) {
        setLocalError(
          (err as Error).message || t('Failed to switch speed limit'),
        );
      } finally {
        busyRef.current = false;
        setLocalPendingMode(null);
      }
    },
    [currentMode, onSelectMode, onToggle],
  );

  return (
    <DashboardTile label={t('Speed limit')} compact={compact}>
      <Modes $compact={compact} $columns={showAuto ? 3 : 2}>
        <ModeButton
          type="button"
          $compact={compact}
          $active={currentMode === 'off'}
          disabled={activePending !== null}
          aria-busy={activePending === 'off'}
          onClick={() => void handleSelect('off')}
        >
          {activePending === 'off' ? (
            <Spinner $size={compact ? 15 : 18} />
          ) : (
            <Gauge />
          )}
          {t('Regular')}
        </ModeButton>
        <ModeButton
          type="button"
          $compact={compact}
          $active={currentMode === 'on'}
          disabled={activePending !== null}
          aria-busy={activePending === 'on'}
          onClick={() => void handleSelect('on')}
        >
          {activePending === 'on' ? (
            <Spinner $size={compact ? 15 : 18} />
          ) : (
            <Activity />
          )}
          {t('Low speed')}
        </ModeButton>
        {showAuto ? (
          <ModeButton
            type="button"
            $compact={compact}
            $active={currentMode === 'auto'}
            disabled={activePending !== null}
            aria-busy={activePending === 'auto'}
            onClick={() => void handleSelect('auto')}
          >
            {activePending === 'auto' ? (
              <Spinner $size={compact ? 15 : 18} />
            ) : (
              <Sparkles />
            )}
            {t('Auto')}
          </ModeButton>
        ) : null}
      </Modes>
      {displayedError ? (
        <ErrorText role="alert">{displayedError}</ErrorText>
      ) : null}
      {detailed ? (
        <Metrics $columns={narrow ? 1 : 2}>
          <Metric>
            <SectionLabel>{t('Download limit')}</SectionLabel>
            <MetricValue title={formatSpeed(effectiveDownload)}>
              {formatSpeed(effectiveDownload)}
            </MetricValue>
          </Metric>
          <Metric>
            <SectionLabel>{t('Upload limit')}</SectionLabel>
            <MetricValue title={formatSpeed(effectiveUpload)}>
              {formatSpeed(effectiveUpload)}
            </MetricValue>
          </Metric>
        </Metrics>
      ) : null}
      <Row $compact={compact}>
        <TileCaption
          $compact={compact}
          title={
            currentMode !== 'off'
              ? t('Download {0} · Upload {1} · {2}', {
                  '0': formatSpeed(effectiveDownload),
                  '1': formatSpeed(effectiveUpload),
                  '2': reason ?? turtle ?? 'on',
                })
              : t('No speed limit currently')
          }
        >
          {currentMode !== 'off'
            ? t('Download {0} · Upload {1}', {
                '0': formatSpeed(effectiveDownload),
                '1': formatSpeed(effectiveUpload),
              })
            : t('No limit')}
        </TileCaption>
        <LinkButton type="button" onClick={() => navigate('settings')}>
          {t('Settings')}
        </LinkButton>
      </Row>
    </DashboardTile>
  );
};
