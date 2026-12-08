// info 本地模型整合包卡片
// info 位于标题与 tab 之间，提供下载、导入与清除，并展示当前接管路径

import { useCallback, useMemo } from 'react';
import { Button, Modal, Tooltip, Typography } from 'antd';
import {
  CloudDownloadOutlined,
  DeleteOutlined,
  DownloadOutlined,
  FolderOpenOutlined,
  InboxOutlined,
} from '@ant-design/icons';
import {
  LOCAL_MODEL_PACK_DOWNLOAD_URL,
  LOCAL_MODEL_PACK_LITE_DOWNLOAD_URL,
  comparePackVersions,
  latestPackRelease,
  type LocalModelPackStatus,
} from '../../../../../../../../../shared/ide/localModelPack';
import type { TFunction } from '../../../i18n/types';
import { resolveLocalModelPackError } from './localModelPackError';
import type { LocalModelPackController } from './useLocalModelPack';

/** 卡片属性 */
export interface LocalModelPackCardProps {
  /** 整合包控制器 */
  controller: LocalModelPackController;
  /** 翻译函数 */
  t: TFunction;
}

/** 解析弹窗挂载容器 */
function resolveModalContainer(): HTMLElement | false {
  return document.querySelector<HTMLElement>('.ref-settings-root') ?? document.getElementById('root') ?? false;
}

/** 状态展示 */
function resolveStatusDisplay(
  status: LocalModelPackStatus | null,
  loading: boolean,
  t: TFunction,
): { label: string; className: string } {
  if (loading) {
    return {
      label: t('settings.localModels.pack.status.loading'),
      className: 'ref-mcp-status ref-mcp-status--connecting',
    };
  }
  if (!status?.imported) {
    return {
      label: t('settings.localModels.pack.status.notImported'),
      className: 'ref-mcp-status ref-mcp-status--not-started',
    };
  }
  if (!status.valid) {
    return {
      label: t('settings.localModels.pack.status.invalid'),
      className: 'ref-mcp-status ref-mcp-status--error',
    };
  }
  return {
    label: t('settings.localModels.pack.status.imported'),
    className: 'ref-mcp-status ref-mcp-status--connected',
  };
}

/** 整合包卡片 */
export function LocalModelPackCard({ controller, t }: LocalModelPackCardProps) {
  const { status, loading, importing, clearing, importPack, clearPack } = controller;
  const display = useMemo(() => resolveStatusDisplay(status, loading, t), [loading, status, t]);
  const errorText = useMemo(
    () => resolveLocalModelPackError(status?.error, t),
    [status?.error, t],
  );
  const latestRelease = useMemo(() => latestPackRelease(), []);
  const displayVersion = status?.packVersion ?? latestRelease?.version ?? '';
  const updateAvailable = Boolean(
    status?.packVersion &&
      latestRelease &&
      comparePackVersions(latestRelease.version, status.packVersion) > 0,
  );
  const downloadUrl = latestRelease?.downloadUrl ?? LOCAL_MODEL_PACK_DOWNLOAD_URL;
  /** 简版整合包下载地址（独立网盘分享） */
  const liteDownloadUrl = LOCAL_MODEL_PACK_LITE_DOWNLOAD_URL;

  /** 打开网盘下载地址 */
  const handleDownload = useCallback(() => {
    if (!downloadUrl) return;
    void window.yunaShell?.invoke('shell:openExternalUrl', downloadUrl).catch(() => undefined);
  }, [downloadUrl]);

  /** 打开简版整合包下载地址 */
  const handleDownloadLite = useCallback(() => {
    if (!liteDownloadUrl) return;
    void window.yunaShell?.invoke('shell:openExternalUrl', liteDownloadUrl).catch(() => undefined);
  }, [liteDownloadUrl]);

  /** 清除前确认 */
  const handleClear = useCallback(() => {
    if (!status?.imported) return;
    Modal.confirm({
      title: t('settings.localModels.pack.clearConfirmTitle'),
      content: t('settings.localModels.pack.clearConfirmContent'),
      okText: t('settings.localModels.pack.clearConfirmOk'),
      cancelText: t('settings.localModels.pack.clearConfirmCancel'),
      okButtonProps: { danger: true },
      getContainer: resolveModalContainer(),
      onOk: async () => {
        const result = await clearPack();
        if (!result?.rootDir) return;
        Modal.info({
          title: t('settings.localModels.pack.clearedTitle'),
          content: (
            <div className="ref-local-model-pack-clear">
              <p>{t('settings.localModels.pack.deleteHint')}</p>
              <Typography.Text copyable={{ text: result.rootDir }}>{result.rootDir}</Typography.Text>
            </div>
          ),
          okText: t('settings.localModels.pack.clearConfirmOk'),
          getContainer: resolveModalContainer(),
        });
      },
    });
  }, [clearPack, status?.imported, t]);

  return (
    <div className="ref-settings-agent-card ref-local-model-pack-card">
      <div className="ref-local-model-pack-head">
        <div className="ref-local-model-pack-title">
          <span className="ref-local-model-pack-icon"><InboxOutlined /></span>
          <div>
            <div className="ref-local-model-pack-title-row">
              <span className="ref-settings-agent-card-title">{t('settings.localModels.pack.title')}</span>
              {displayVersion ? (
                <span className="ref-local-model-pack-version">v{displayVersion}</span>
              ) : null}
              {updateAvailable && latestRelease ? (
                <span className="ref-local-model-pack-update">
                  {t('settings.localModels.pack.updateAvailable', { version: latestRelease.version })}
                </span>
              ) : null}
            </div>
            <p className="ref-settings-agent-card-desc">{t('settings.localModels.pack.desc')}</p>
          </div>
        </div>
        <span className={display.className}>{display.label}</span>
      </div>

      {status?.imported ? (
        <div className="ref-local-model-pack-path">
          <span>{t('settings.localModels.pack.pathLabel')}</span>
          <Typography.Text copyable={{ text: status.rootDir }} ellipsis>
            {status.rootDir}
          </Typography.Text>
        </div>
      ) : null}

      {errorText ? (
        <div className="ref-local-model-pack-error">{errorText}</div>
      ) : null}

      {status?.warnings?.length ? (
        <div className="ref-local-model-pack-warnings">
          {status.warnings.slice(0, 3).map((warning, index) => (
            <span key={`${warning}-${index}`}>{warning}</span>
          ))}
        </div>
      ) : null}

      <div className="ref-local-model-pack-actions">
        <Tooltip
          title={downloadUrl ? t('settings.localModels.pack.downloadHint') : t('settings.localModels.pack.downloadDisabled')}
        >
          <Button
            size="small"
            icon={<CloudDownloadOutlined />}
            disabled={!downloadUrl || importing || clearing}
            title={downloadUrl ? t('settings.localModels.pack.downloadHint') : t('settings.localModels.pack.downloadDisabled')}
            onClick={handleDownload}
          >
            {t('settings.localModels.pack.download')}
          </Button>
        </Tooltip>
        <Tooltip
          title={liteDownloadUrl ? t('settings.localModels.pack.downloadLiteHint') : t('settings.localModels.pack.downloadLiteDisabled')}
        >
          <Button
            size="small"
            icon={<DownloadOutlined />}
            disabled={!liteDownloadUrl || importing || clearing}
            title={liteDownloadUrl ? t('settings.localModels.pack.downloadLiteHint') : t('settings.localModels.pack.downloadLiteDisabled')}
            onClick={handleDownloadLite}
          >
            {t('settings.localModels.pack.downloadLite')}
          </Button>
        </Tooltip>
        <Button
          type="primary"
          size="small"
          icon={<FolderOpenOutlined />}
          loading={importing}
          disabled={clearing}
          onClick={() => void importPack()}
        >
          {t('settings.localModels.pack.import')}
        </Button>
        {status?.imported ? (
          <Button
            danger
            size="small"
            icon={<DeleteOutlined />}
            loading={clearing}
            disabled={importing}
            onClick={handleClear}
          >
            {t('settings.localModels.pack.clear')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
