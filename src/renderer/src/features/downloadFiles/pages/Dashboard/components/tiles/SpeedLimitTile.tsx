import { t } from '../../../../i18n';
import React, { useCallback, useState } from 'react';
import { Activity, Gauge } from 'lucide-react';
import type { TurtleState } from '../../../../../../apis/aria2/speedLimit';
import { useDownloadCenterNav } from '../../../../providers/useDownloadCenterNav';
import { Spinner } from '../../../../components/ui/Feedback';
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
  /** 低速模式 */
  turtle?: TurtleState;
  /** 生效原因 */
  reason?: string;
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
  turtle,
  reason,
  span,
}: SpeedLimitTileProps) => {
  const { navigate } = useDownloadCenterNav();
  const [pending, setPending] = useState<boolean | null>(null);
  const resolvedSpan = span ?? { w: 1, h: 1 };
  const level = getTileContentLevel(resolvedSpan);
  const compact = level === 'compact';
  const detailed = level === 'detailed';
  const narrow = isNarrowTile(resolvedSpan);
  const effectiveDownload = downloadLimit || DEFAULT_SPEED_LIMIT_BYTES;
  const effectiveUpload = uploadLimit || DEFAULT_SPEED_LIMIT_BYTES;

  // 切换限速模式
  const handleToggle = useCallback(
    async (nextLimited: boolean) => {
      if (pending !== null || nextLimited === limited) {
        return;
      }
      setPending(nextLimited);
      try {
        await onToggle(nextLimited);
      } finally {
        setPending(null);
      }
    },
    [limited, onToggle, pending],
  );

  return (
    <DashboardTile label={t("Speed limit")} compact={compact}>
      <Modes $compact={compact}>
        <ModeButton
          type="button"
          $compact={compact}
          $active={!limited}
          disabled={pending !== null}
          aria-busy={pending === false}
          onClick={() => void handleToggle(false)}
        >
          {pending === false ? <Spinner $size={compact ? 15 : 18} /> : <Gauge />}
          {t("Regular")}
        </ModeButton>
        <ModeButton
          type="button"
          $compact={compact}
          $active={limited}
          disabled={pending !== null}
          aria-busy={pending === true}
          onClick={() => void handleToggle(true)}
        >
          {pending === true ? (
            <Spinner $size={compact ? 15 : 18} />
          ) : (
            <Activity />
          )}
          {t("Low speed")}
        </ModeButton>
      </Modes>
      {detailed ? (
        <Metrics $columns={narrow ? 1 : 2}>
          <Metric>
            <SectionLabel>{t("Download limit")}</SectionLabel>
            <MetricValue title={formatSpeed(effectiveDownload)}>
              {formatSpeed(effectiveDownload)}
            </MetricValue>
          </Metric>
          <Metric>
            <SectionLabel>{t("Upload limit")}</SectionLabel>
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
            limited
              ? t("Download {0} · Upload {1} · {2}", { "0": formatSpeed(effectiveDownload), "1": formatSpeed(effectiveUpload), "2": reason ?? turtle ?? 'on' })
              : t("No speed limit currently")
          }
        >
          {limited
            ? t("Download {0} · Upload {1}", { "0": formatSpeed(effectiveDownload), "1": formatSpeed(effectiveUpload) })
            : t("No limit")}
        </TileCaption>
        <LinkButton type="button" onClick={() => navigate('settings')}>
          {t("Settings")}
        </LinkButton>
      </Row>
    </DashboardTile>
  );
};
