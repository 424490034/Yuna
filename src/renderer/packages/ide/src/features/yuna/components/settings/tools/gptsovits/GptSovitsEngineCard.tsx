// info GPT-SoVITS 引擎卡片：安装状态、下载进度与已有目录接入

import { useCallback } from 'react';
import { Button, Progress } from 'antd';
import type { GptSovitsStatusPayload } from '../../../../../../../../../../shared/ide/gptsovits';
import { useYunaWindowPick } from '../../../../apis/filee';
import { useI18n } from '../../../../i18n';

/** 引擎卡片入参 */
export interface GptSovitsEngineCardProps {
  /** 聚合状态 */
  status: GptSovitsStatusPayload | null;
  /** 当前动作 */
  busy: string;
  /** 安装引擎 */
  onInstall: () => void;
  /** 使用已有目录 */
  onUseDir: (dir: string) => void;
  /** 卸载显存 */
  onUnload: () => void;
  /** 重启服务 */
  onRestart: () => void;
  /** 暂停播放 */
  onPause: () => void;
  /** 继续播放 */
  onResume: () => void;
  /** 预热模型 */
  onWarmup: () => void;
  /** 刷新状态 */
  onRefresh: () => void;
  /** 打开服务日志（资源管理器定位） */
  onOpenLog: () => void;
}

/**
 * GPT-SoVITS 引擎卡片
 */
export function GptSovitsEngineCard(props: GptSovitsEngineCardProps) {
  const {
    status,
    busy,
    onInstall,
    onUseDir,
    onUnload,
    onRestart,
    onPause,
    onResume,
    onWarmup,
    onRefresh,
    onOpenLog,
  } = props;
  const { t } = useI18n();
  const [, pickDirectory] = useYunaWindowPick();
  const engine = status?.engine;
  const download = status?.download;
  const installing =
    download?.phase === 'manifest' ||
    download?.phase === 'downloading' ||
    download?.phase === 'verifying' ||
    download?.phase === 'extracting';
  const percent =
    download && download.bytesTotal > 0
      ? Math.min(100, Math.round((download.bytesDone / download.bytesTotal) * 100))
      : 0;

  /** 选择已有整合包目录 */
  const handlePickDir = useCallback(async () => {
    const picked = await pickDirectory({
      data: {
        mode: 'open',
        kind: 'directory',
        title: t('settings.gptsovits.enginePickTitle'),
      },
    });
    const dir = picked.data?.path;
    if (picked.data?.ok && dir) {
      onUseDir(dir);
    }
  }, [onUseDir, pickDirectory, t]);

  return (
    <section className="ref-settings-agent-card ref-gptsovits-card">
      <div className="ref-gptsovits-card-head">
        <div className="ref-settings-agent-card-title">{t('settings.gptsovits.engineTitle')}</div>
        <span
          className={`ref-mcp-status ${
            engine?.installed ? 'ref-mcp-status--connected' : 'ref-mcp-status--not-started'
          }`}
        >
          {engine?.installed
            ? t('settings.gptsovits.engineReady')
            : t('settings.gptsovits.engineMissing')}
        </span>
      </div>
      <p className="ref-settings-agent-card-desc">{t('settings.gptsovits.engineDesc')}</p>
      <div className="ref-settings-git-field">
        <span className="ref-settings-git-label">{t('settings.gptsovits.engineDir')}</span>
        <span className="ref-gptsovits-path" title={engine?.dir}>
          {engine?.dir || '—'}
        </span>
      </div>
      {engine?.installed ? (
        <p className="ref-gptsovits-muted">
          {status?.service
            ? t('settings.gptsovits.engineServiceOn')
            : t('settings.gptsovits.engineServiceOff')}
          {' · '}
          {status?.loaded
            ? t('settings.gptsovits.engineModelLoaded')
            : t('settings.gptsovits.engineModelUnloaded')}
        </p>
      ) : null}
      {/* 服务离线且存在失败记录：展示崩溃原因与日志入口 */}
      {engine?.installed && status?.service === false && status?.serviceFailure ? (
        <p role="alert" className="ref-gptsovits-error">
          {status.serviceFailure}
          {' '}
          <Button
            type="link"
            size="small"
            className="ref-gptsovits-log-link"
            onClick={onOpenLog}
          >
            {t('settings.gptsovits.serviceFailureOpenLog')}
          </Button>
        </p>
      ) : null}
      {installing ? (
        <div className="ref-gptsovits-progress">
          <Progress
            percent={percent}
            status="active"
            size="small"
            strokeColor="var(--void-accent)"
            railColor="var(--void-bg-2)"
          />
          <span className="ref-gptsovits-muted">
            {download?.message || download?.error || t('settings.gptsovits.engineInstalling')}
          </span>
        </div>
      ) : null}
      {download?.phase === 'error' ? (
        <p role="alert" className="ref-gptsovits-error">
          {download.error}
        </p>
      ) : null}
      <div className="ref-gptsovits-actions">
        <Button
          type="primary"
          size="small"
          loading={busy === 'engine-install' || installing}
          disabled={installing}
          onClick={onInstall}
        >
          {engine?.installed
            ? t('settings.gptsovits.engineRepair')
            : t('settings.gptsovits.engineDownload')}
        </Button>
        <Button size="small" loading={busy === 'engine-use-dir'} onClick={() => void handlePickDir()}>
          {t('settings.gptsovits.engineUseDir')}
        </Button>
        <Button size="small" loading={busy === 'status'} onClick={onRefresh}>
          {t('settings.gptsovits.engineRefresh')}
        </Button>
        {engine?.installed ? (
          <>
            <Button size="small" loading={busy === 'service-warmup'} onClick={onWarmup}>
              {t('settings.gptsovits.engineWarmup')}
            </Button>
            <Button size="small" loading={busy === 'service-restart'} onClick={onRestart}>
              {t('settings.gptsovits.engineRestart')}
            </Button>
            <Button
              size="small"
              disabled={!status?.service}
              loading={busy === 'service-pause'}
              onClick={onPause}
            >
              {t('settings.gptsovits.enginePause')}
            </Button>
            <Button
              size="small"
              disabled={!status?.service}
              loading={busy === 'service-resume'}
              onClick={onResume}
            >
              {t('settings.gptsovits.engineResume')}
            </Button>
            <Button
              size="small"
              disabled={!status?.service}
              loading={busy === 'service-unload'}
              onClick={onUnload}
            >
              {t('settings.gptsovits.engineUnload')}
            </Button>
          </>
        ) : null}
      </div>
    </section>
  );
}
