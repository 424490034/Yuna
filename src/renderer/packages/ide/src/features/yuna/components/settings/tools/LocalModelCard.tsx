// info 本地模型卡片
// info 展示标题、描述、体积、状态徽标、下载进度与操作按钮

import type { ReactNode } from 'react';
import { Button, Progress } from 'antd';
import {
  CloseCircleOutlined,
  CloudDownloadOutlined,
  DeleteOutlined,
  DisconnectOutlined,
  DownloadOutlined,
  FolderOpenOutlined,
  ReloadOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import type { TFunction } from '../../../i18n/types';
import { formatBytes, formatEta, formatSpeed } from './localModelsFormat';
import type {
  LocalModelKind,
  LocalModelStatus,
  LocalModelStatusDisplay,
  LocalModelStatusPayload,
} from './localModels.types';

/** 状态徽标样式映射 */
const STATUS_CLASS: Record<LocalModelStatus, string> = {
  not_downloaded: 'ref-mcp-status ref-mcp-status--not-started',
  downloading: 'ref-mcp-status ref-mcp-status--connecting',
  ready: 'ref-mcp-status ref-mcp-status--connected',
  error: 'ref-mcp-status ref-mcp-status--error',
  unsupported: 'ref-mcp-status ref-mcp-status--stopped',
  online: 'ref-mcp-status ref-mcp-status--connected',
  needs_config: 'ref-mcp-status ref-mcp-status--stopped',
};

/** 组装状态徽标展示 */
function resolveStatusDisplay(
  status: LocalModelStatus,
  progress: number,
  t: TFunction,
): LocalModelStatusDisplay {
  switch (status) {
    case 'downloading':
      return {
        label: t('settings.localModels.status.downloadingProgress', {
          percent: Math.round(progress),
        }),
        className: STATUS_CLASS.downloading,
      };
    case 'ready':
      return { label: t('settings.localModels.status.ready'), className: STATUS_CLASS.ready };
    case 'online':
      return { label: t('settings.localModels.status.online'), className: STATUS_CLASS.online };
    case 'error':
      return { label: t('settings.localModels.status.error'), className: STATUS_CLASS.error };
    case 'unsupported':
      return {
        label: t('settings.localModels.status.unsupported'),
        className: STATUS_CLASS.unsupported,
      };
    case 'needs_config':
      return {
        label: t('settings.localModels.status.needsConfig'),
        className: STATUS_CLASS.needs_config,
      };
    default:
      return {
        label: t('settings.localModels.status.notDownloaded'),
        className: STATUS_CLASS.not_downloaded,
      };
  }
}

/** 本地模型卡片属性 */
interface LocalModelCardProps {
  /** 模型种类 */
  kind: LocalModelKind;
  /** 卡片标题 */
  title: string;
  /** 卡片描述 */
  description: string;
  /** 体积文案 */
  size: string;
  /** 标题图标 */
  icon: ReactNode;
  /** 状态标识 */
  status: LocalModelStatus;
  /** 下载进度 */
  progress: number;
  /** 进度详情（速度/总量/剩余时间） */
  progressInfo: LocalModelStatusPayload | null;
  /** 是否下载中 */
  downloading: boolean;
  /** 是否在线模型（Edge，无需下载/删除） */
  online?: boolean;
  /** 是否由整合包接管（隐藏下载/导入/删除动作） */
  packActive?: boolean;
  /** 是否登记了外部目录 */
  externalActive?: boolean;
  /** 是否允许文件夹登记 */
  externalImportable?: boolean;
  /** 内嵌选择控件 */
  extra?: ReactNode;
  /** 就绪后的来源提示（如 FFmpeg 来自环境变量/本地模型/系统 PATH） */
  sourceHint?: ReactNode;
  /** 打开官方下载页 */
  onOpenDownload: () => void;
  /** 选择外部目录 */
  onImportExternal: () => void;
  /** 取消外部目录登记 */
  onClearExternal: () => void;
  /** 翻译函数 */
  t: TFunction;
  /** 下载 */
  onDownload: () => void;
  /** 取消 */
  onCancel: () => void;
  /** 删除 */
  onRemove: () => void;
  /** 手动重置（清理残留/中断卡死下载） */
  onReset: () => void;
}

/** 本地模型卡片 */
export function LocalModelCard(props: LocalModelCardProps) {
  const {
    kind,
    title,
    description,
    size,
    icon,
    status,
    progress,
    progressInfo,
    downloading,
    online = false,
    packActive = false,
    externalActive = false,
    externalImportable = true,
    extra,
    sourceHint,
    t,
    onOpenDownload,
    onImportExternal,
    onClearExternal,
    onDownload,
    onCancel,
    onRemove,
    onReset,
  } = props;
  const statusDisplay = resolveStatusDisplay(status, progress, t);
  const isUnsupported = status === 'unsupported';
  const isDownloading = status === 'downloading' || downloading;
  /** 下载中明细：已下载/总量 · 速度 · 剩余时间 */
  const metrics = isDownloading && progressInfo ? (
    <span className="ref-local-model-metrics">
      {`${formatBytes(progressInfo.loaded)} / ${formatBytes(progressInfo.total)} · ${formatSpeed(progressInfo.bytesPerSecond)} · ${t('settings.localModels.etaPrefix')} ${formatEta(progressInfo.etaSeconds, t)}`}
    </span>
  ) : null;

  return (
    <div
      className={`ref-local-model-card${packActive ? ' ref-local-model-card--pack' : ''}`}
      data-model-kind={kind}
    >
      <div className="ref-local-model-card-head">
        <div className="ref-local-model-card-title">
          <span className="ref-local-model-card-icon">{icon}</span>
          <span>{title}</span>
        </div>
        <div className="ref-local-model-card-meta">
          <span className="ref-local-model-card-size">{size}</span>
          <span className={statusDisplay.className}>{statusDisplay.label}</span>
        </div>
      </div>

      <p className="ref-local-model-card-desc">{description}</p>

      {extra}

      {isDownloading ? (
        <div className="ref-local-model-progress">
          <Progress
            percent={Math.round(progress)}
            status="active"
            size="small"
            strokeColor="var(--void-accent)"
            railColor="var(--void-bg-2)"
          />
          {metrics}
        </div>
      ) : null}

      {isUnsupported ? (
        <div className="ref-local-model-unsupported">
          <WarningOutlined />
          <span>{t('settings.localModels.unsupportedNotice')}</span>
        </div>
      ) : null}

      {status === 'error' && progressInfo?.error ? (
        <p className="ref-local-model-error" title={progressInfo.error}>
          {progressInfo.error}
        </p>
      ) : null}

      {online ? (
        <div className="ref-local-model-online">
          <CloudDownloadOutlined />
          <span>{t('settings.localModels.onlineNotice')}</span>
        </div>
      ) : null}

      {sourceHint ? <p className="ref-local-model-source">{sourceHint}</p> : null}

      <div className="ref-local-model-actions">
        {!online && !packActive && status === 'not_downloaded' && !isUnsupported ? (
          <Button type="primary" size="small" icon={<DownloadOutlined />} onClick={onDownload}>
            {t('settings.localModels.action.download')}
          </Button>
        ) : null}
        {!online && !packActive && isDownloading ? (
          <Button danger size="small" icon={<CloseCircleOutlined />} onClick={onCancel}>
            {t('settings.localModels.action.cancel')}
          </Button>
        ) : null}
        {!online && !packActive && status === 'ready' ? (
          <Button danger size="small" icon={<DeleteOutlined />} onClick={onRemove}>
            {t('settings.localModels.action.remove')}
          </Button>
        ) : null}
        {!online && !packActive && status === 'error' ? (
          <Button size="small" icon={<DownloadOutlined />} onClick={onDownload}>
            {t('settings.localModels.action.retry')}
          </Button>
        ) : null}
        {!online && !packActive && !isUnsupported ? (
          <Button size="small" icon={<ReloadOutlined />} onClick={onReset}>
            {t('settings.localModels.action.reset')}
          </Button>
        ) : null}
        {!online && !packActive && !isUnsupported ? (
          <Button size="small" icon={<CloudDownloadOutlined />} onClick={onOpenDownload}>
            {t('settings.localModels.action.manualDownload')}
          </Button>
        ) : null}
        {!online && !packActive && !isUnsupported && externalImportable ? (
          <Button size="small" icon={<FolderOpenOutlined />} onClick={onImportExternal}>
            {t('settings.localModels.action.pickFolder')}
          </Button>
        ) : null}
        {!online && !packActive && !isUnsupported && externalActive ? (
          <Button size="small" icon={<DisconnectOutlined />} onClick={onClearExternal}>
            {t('settings.localModels.action.clearExternal')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
