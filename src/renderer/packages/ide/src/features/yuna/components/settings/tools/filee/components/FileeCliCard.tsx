// info 转换内核（CLI 运行时）卡片
// info 展示安装状态、下载进度、运行时/引擎/配置目录与下载/取消/移除操作

import { Button, Progress, Spin } from 'antd'
import {
  CloseCircleOutlined,
  DeleteOutlined,
  DownloadOutlined,
  FolderOpenOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import type { TFunction } from '../../../../../i18n/types'
import { cliStatusClass, formatEta, formatSpeed } from '../fileeFormat'
import type { FileeCliSnapshot, FileeSettingsResponse } from '../filee.types'

// info 状态文案 key
const STATUS_KEY: Record<FileeCliSnapshot['status'], string> = {
  not_installed: 'settings.filee.cli.status.notInstalled',
  downloading: 'settings.filee.cli.status.downloading',
  ready: 'settings.filee.cli.status.ready',
  error: 'settings.filee.cli.status.error',
}

// info 来源文案 key
const SOURCE_KEY: Record<string, string> = {
  'bundled-download': 'settings.filee.cli.source.bundled-download',
  'bundled-app': 'settings.filee.cli.source.bundled-app',
  'user-installed': 'settings.filee.cli.source.user-installed',
}

// info 卡片属性
interface FileeCliCardProps {
  /** 安装快照 */
  snapshot: FileeCliSnapshot | null
  /** 是否加载中 */
  loading: boolean
  /** 是否有操作进行中 */
  pending: boolean
  /** 设置快照 */
  settings: FileeSettingsResponse | null
  /** 是否保存目录中 */
  settingsSaving: boolean
  /** 翻译函数 */
  t: TFunction
  /** 更改运行时目录 */
  onChangeInstallDir: () => void
  /** 恢复默认目录 */
  onResetInstallDir: () => void
  /** 下载 */
  onDownload: () => void
  /** 取消下载 */
  onCancel: () => void
  /** 移除 */
  onRemove: () => void
}

// info 转换内核卡片
export function FileeCliCard(props: FileeCliCardProps) {
  const { snapshot, loading, pending, settings, settingsSaving, t } = props
  const status = snapshot?.status ?? 'not_installed'
  const progress = snapshot?.progress
  const downloading = status === 'downloading'
  const metrics = downloading && progress ? (
    <span className="ref-filee-metrics">
      {`${Math.round(progress.percent)}% · ${formatSpeed(progress.bytesPerSecond)} · ${t('settings.filee.etaPrefix')} ${formatEta(progress.etaSeconds, t)}`}
    </span>
  ) : null

  return (
    <div className="ref-settings-agent-card ref-filee-card" data-filee-block="cli">
      <div className="ref-filee-card-head">
        <div className="ref-filee-card-title">{t('settings.filee.cli.title')}</div>
        <span className={cliStatusClass(status)}>{t(STATUS_KEY[status])}</span>
      </div>
      <p className="ref-filee-card-desc">{t('settings.filee.cli.desc')}</p>

      {loading ? (
        <p className="ref-filee-hint">
          <Spin size="small" /> {t('settings.filee.cli.loading')}
        </p>
      ) : null}

      {downloading ? (
        <div className="ref-filee-progress">
          <Progress percent={Math.round(progress?.percent ?? 0)} status="active" size="small" />
          <span className="ref-filee-hint">
            {progress?.phase === 'extract' ? t('settings.filee.cli.phase.extract') : t('settings.filee.cli.phase.download')}
            {metrics ? ' · ' : ''}
            {metrics}
          </span>
        </div>
      ) : null}

      {status === 'error' && snapshot?.error ? (
        <p className="ref-filee-error">{snapshot.error}</p>
      ) : null}

      {status === 'ready' ? (
        <div className="ref-filee-meta-row">
          <span className="ref-filee-meta-label">{t('settings.filee.cli.version')}</span>
          <span className="ref-filee-meta-value">{snapshot?.version ?? '—'}</span>
          {snapshot?.source ? (
            <span className="ref-filee-tag">{t(SOURCE_KEY[snapshot.source] ?? '')}</span>
          ) : null}
        </div>
      ) : null}

      <div className="ref-filee-field">
        <span className="ref-filee-field-label">{t('settings.filee.cli.installDir')}</span>
        <span className="ref-filee-field-value" title={settings?.installDir}>
          {settings?.installDir ?? snapshot?.installDir ?? '—'}
        </span>
        <Button size="small" icon={<FolderOpenOutlined />} loading={settingsSaving} onClick={props.onChangeInstallDir}>
          {t('settings.filee.cli.changeDir')}
        </Button>
        <Button size="small" loading={settingsSaving} onClick={props.onResetInstallDir}>
          {t('settings.filee.cli.resetDir')}
        </Button>
      </div>

      <div className="ref-filee-field">
        <span className="ref-filee-field-label">{t('settings.filee.cli.engineDir')}</span>
        <span className="ref-filee-field-value" title={settings?.engineDir}>
          {settings?.engineDir ?? '—'}
        </span>
      </div>

      <div className="ref-filee-field">
        <span className="ref-filee-field-label">{t('settings.filee.cli.configDir')}</span>
        <span className="ref-filee-field-value" title={settings?.configDir}>
          {settings?.configDir ?? '—'}
        </span>
      </div>

      <p className="ref-filee-hint">{t('settings.filee.cli.engineDirHint')}</p>

      <div className="ref-filee-actions">
        {status === 'not_installed' ? (
          <Button type="primary" size="small" icon={<DownloadOutlined />} loading={pending} onClick={props.onDownload}>
            {t('settings.filee.cli.action.download')}
          </Button>
        ) : null}
        {downloading ? (
          <Button danger size="small" icon={<CloseCircleOutlined />} loading={pending} onClick={props.onCancel}>
            {t('settings.filee.cli.action.cancel')}
          </Button>
        ) : null}
        {status === 'error' ? (
          <>
            <Button type="primary" size="small" icon={<ReloadOutlined />} loading={pending} onClick={props.onDownload}>
              {t('settings.filee.cli.action.retry')}
            </Button>
            <Button danger size="small" icon={<DeleteOutlined />} loading={pending} onClick={props.onRemove}>
              {t('settings.filee.cli.action.remove')}
            </Button>
          </>
        ) : null}
        {status === 'ready' ? (
          <Button danger size="small" icon={<DeleteOutlined />} loading={pending} onClick={props.onRemove}>
            {t('settings.filee.cli.action.remove')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

export default FileeCliCard
