import { t } from '../../../i18n';
import React, { useCallback, useMemo } from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { useMessage } from '../../../../../hooks/useMessage';
import { useGetMediaToolsStatus } from '../../../../../apis/aria2/media';
import { useProjectOpenExplorer } from '../../../../../apis/basicsOrder';
import { copyText } from '../../../../../utils/copy';
import {
  Actions,
  Badge,
  BadgeRow,
  PanelBody,
  PanelSection,
  PanelTitle,
  RowHint,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/** 二进制来源文本 */
const SOURCE_LABELS: Record<string, string> = {
  env: t('Environment variable'),
  'local-model': t('Local models'),
  'filee-engine': t('Filee engine'),
  'bundled-asset': t('Bundled asset'),
  'system-path': t('System PATH'),
  none: t('Not found'),
};

/**
 * 下载中心媒体工具设置
 * 展示 ffmpeg/ffprobe 可用性与路径，便于排查媒体合并失败
 */
export const MediaToolsPanel: React.FC = () => {
  const message = useMessage();
  const [statusResult, refetch] = useGetMediaToolsStatus();
  const [, openExplorer] = useProjectOpenExplorer();
  const status = statusResult.data;
  const sourceLabel = useMemo(
    () => SOURCE_LABELS[status?.source ?? 'none'] ?? t('Unknown'),
    [status?.source],
  );
  const verification = status?.verification?.ffmpeg ?? null;

  /** 刷新状态 */
  const handleRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  /** 在文件管理器中定位 ffmpeg */
  const handleReveal = useCallback(() => {
    if (!status?.ffmpegPath) {
      return;
    }
    void openExplorer({
      data: { projectLocalPath: status.ffmpegPath, isSelect: true },
    });
  }, [openExplorer, status?.ffmpegPath]);

  /** 复制 ffmpeg 路径 */
  const handleCopy = useCallback(() => {
    if (!status?.ffmpegPath) {
      return;
    }
    copyText(status.ffmpegPath);
    message.success(t('Path copied'));
  }, [message, status?.ffmpegPath]);

  return (
    <PanelBody>
      {statusResult.loading && !status ? (
        <StatusLine>
          <span>
            <Spinner $size={14} /> {t('Checking media tools...')}
          </span>
        </StatusLine>
      ) : null}
      <PanelSection>
        <PanelTitle>{t('Runtime status')}</PanelTitle>
        <StatusCard>
          <BadgeRow>
            <Badge $tone={status?.available ? 'ok' : 'warn'}>
              {status?.available ? t('FFmpeg available') : t('FFmpeg unavailable')}
            </Badge>
            {status?.ffprobePath ? (
              <Badge $tone="ok">{t('FFprobe available')}</Badge>
            ) : (
              <Badge $tone="warn">{t('FFprobe unavailable')}</Badge>
            )}
            {verification ? (
              <Badge
                $tone={
                  verification.status === 'failed'
                    ? 'warn'
                    : verification.status === 'verified'
                      ? 'ok'
                      : 'muted'
                }
              >
                {verification.status === 'failed'
                  ? t('Verification failed')
                  : verification.status === 'verified'
                    ? t('Verified')
                    : t('Unverified')}
              </Badge>
            ) : null}
          </BadgeRow>
          <StatusLine>
            <span>{t('Binary source')}</span>
            <span>{sourceLabel}</span>
          </StatusLine>
          <StatusLine>
            <span>FFmpeg</span>
            <span>{status?.ffmpegPath || '—'}</span>
          </StatusLine>
          <StatusLine>
            <span>FFprobe</span>
            <span>{status?.ffprobePath || '—'}</span>
          </StatusLine>
          {verification ? (
            <StatusLine>
              <span>{t('Integrity')}</span>
              <span>{verification.message}</span>
            </StatusLine>
          ) : null}
          <RowHint>
            {t(
              'HLS/DASH media downloads require FFmpeg to merge audio and video. Download it in Settings > Local Models, or set YUNA_FFMPEG_PATH.',
            )}
          </RowHint>
        </StatusCard>
        <Actions>
          <DownloaderButton
            variant="outline"
            size="sm"
            disabled={!status?.ffmpegPath}
            onClick={handleCopy}
          >
            {t('Copy path')}
          </DownloaderButton>
          <DownloaderButton
            variant="outline"
            size="sm"
            disabled={!status?.ffmpegPath}
            onClick={handleReveal}
          >
            {t('Reveal in folder')}
          </DownloaderButton>
          <DownloaderButton
            variant="primary"
            size="sm"
            loading={statusResult.loading}
            onClick={handleRefresh}
          >
            {t('Refresh')}
          </DownloaderButton>
        </Actions>
      </PanelSection>
    </PanelBody>
  );
};
