import { t } from '../../../i18n';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useGetMediaToolsStatus,
  useInstallMediaFfmpeg,
} from '../../../../../apis/aria2/media';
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
  'filee-engine': t('Filee engine'),
  'bundled-asset': t('Bundled asset'),
  'system-path': t('System PATH'),
  none: t('Not found'),
};

/** 安装状态轮询间隔（毫秒） */
const INSTALL_POLL_INTERVAL_MS = 2000;

/** 安装状态最大轮询次数 */
const INSTALL_POLL_ATTEMPTS = 30;

/**
 * 下载中心媒体工具设置
 * 展示 ffmpeg/ffprobe 可用性与路径，便于排查媒体合并失败
 */
export const MediaToolsPanel: React.FC = () => {
  const message = useMessage();
  const [statusResult, refetch] = useGetMediaToolsStatus();
  const [, installRequest] = useInstallMediaFfmpeg();
  const [, openExplorer] = useProjectOpenExplorer();
  const [installing, setInstalling] = useState(false);
  const status = statusResult.data;
  const sourceLabel = useMemo(
    () => SOURCE_LABELS[status?.source ?? 'none'] ?? t('Unknown'),
    [status?.source],
  );
  const verification = status?.verification?.ffmpeg ?? null;
  // 组件挂载状态
  const mountedRef = useRef(true);
  // 同步挂载状态
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** 刷新状态 */
  const handleRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  /** 安装 FFmpeg 并轮询刷新状态 */
  const handleInstall = useCallback(async (): Promise<void> => {
    if (installing) {
      return;
    }
    setInstalling(true);
    try {
      const response = await installRequest();
      if (!mountedRef.current) {
        return;
      }
      if (response?.data?.available) {
        message.success(t('FFmpeg is already available'));
        await refetch();
        return;
      }
      message.success(t('FFmpeg installation started'));
      for (let attempt = 0; attempt < INSTALL_POLL_ATTEMPTS; attempt += 1) {
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, INSTALL_POLL_INTERVAL_MS);
        });
        if (!mountedRef.current) {
          return;
        }
        const next = await refetch();
        const nextStatus = next?.data;
        const errorMessage =
          nextStatus?.installError ??
          (nextStatus?.verification?.status === 'failed'
            ? nextStatus.verification.message
            : null);
        if (errorMessage) {
          message.error(errorMessage);
          return;
        }
        if (nextStatus?.available) {
          message.success(t('FFmpeg installed successfully'));
          return;
        }
      }
      message.info(t('FFmpeg installation is still running. Refresh later.'));
    } catch (error) {
      if (mountedRef.current) {
        message.error(
          error instanceof Error
            ? error.message
            : t('Failed to install FFmpeg'),
        );
      }
    } finally {
      if (mountedRef.current) {
        setInstalling(false);
      }
    }
  }, [installRequest, installing, message, refetch]);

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
          {verification?.trust.requiresUserAction && verification.trust.message ? (
            <RowHint>{verification.trust.message}</RowHint>
          ) : null}
          <RowHint>
            {t(
              'HLS/DASH media downloads require FFmpeg to merge audio and video. If it is missing, install FFmpeg or set YUNA_FFMPEG_PATH.',
            )}
          </RowHint>
        </StatusCard>
        <Actions>
          {status && !status.available ? (
            <DownloaderButton
              variant="primary"
              size="sm"
              loading={installing}
              onClick={handleInstall}
            >
              {t('Install FFmpeg')}
            </DownloaderButton>
          ) : null}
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
            variant={status && !status.available ? 'outline' : 'primary'}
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
