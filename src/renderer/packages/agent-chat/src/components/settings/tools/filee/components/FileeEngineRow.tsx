// info 转换引擎单行
// info 展示引擎状态、版本、体积与安装/移除/取消操作，安装中显示进度

import { Button, Progress } from 'antd'
import { CloseCircleOutlined, DeleteOutlined, DownloadOutlined } from '@ant-design/icons'
import type { TFunction } from '../../../../../i18n/types'
import { engineLabel, engineStatusClass, formatBytes } from '../fileeFormat'
import type { FileeEngineInfo, FileeEngineInstallProgress } from '../filee.types'

// info 引擎状态文案 key
const STATUS_KEY: Record<FileeEngineInfo['status'], string> = {
  installed: 'settings.filee.engines.status.installed',
  notinstalled: 'settings.filee.engines.status.notinstalled',
  owncopy: 'settings.filee.engines.status.owncopy',
}

// info 引擎行属性
interface FileeEngineRowProps {
  /** 引擎信息 */
  engine: FileeEngineInfo
  /** 安装进度（安装中） */
  progress?: FileeEngineInstallProgress | null
  /** 是否有操作进行中 */
  pending: boolean
  /** 翻译函数 */
  t: TFunction
  /** 安装 */
  onInstall: () => void
  /** 移除 */
  onRemove: () => void
  /** 取消安装 */
  onCancel: () => void
}

// info 转换引擎行
export function FileeEngineRow(props: FileeEngineRowProps) {
  const { engine, progress, pending, t } = props
  const installing = Boolean(progress)
  const percent = progress ? Math.round(progress.fraction * 100) : 0

  return (
    <div className="ref-filee-engine-row" data-engine-id={engine.id}>
      <div className="ref-filee-engine-main">
        <div className="ref-filee-engine-head">
          <span className="ref-filee-engine-name">{engineLabel(engine.id)}</span>
          <span className={engineStatusClass(engine.status)}>{t(STATUS_KEY[engine.status])}</span>
          {engine.version ? (
            <span className="ref-filee-tag">{t('settings.filee.engines.version', { version: engine.version })}</span>
          ) : null}
        </div>
        <span className="ref-filee-hint">
          {t('settings.filee.engines.size', {
            download: formatBytes(engine.downloadSize),
            installed: formatBytes(engine.installedSize),
          })}
        </span>
        {installing ? (
          <div className="ref-filee-progress">
            <Progress percent={percent} status="active" size="small" />
            <span className="ref-filee-hint">{t('settings.filee.engines.installing', { percent })}</span>
          </div>
        ) : null}
        {engine.status === 'owncopy' ? (
          <span className="ref-filee-hint">{t('settings.filee.engines.owncopyHint')}</span>
        ) : null}
      </div>

      <div className="ref-filee-engine-actions">
        {installing ? (
          <Button danger size="small" icon={<CloseCircleOutlined />} loading={pending} onClick={props.onCancel}>
            {t('settings.filee.engines.action.cancel')}
          </Button>
        ) : null}
        {!installing && engine.status === 'notinstalled' && engine.downloadable ? (
          <Button type="primary" size="small" icon={<DownloadOutlined />} loading={pending} onClick={props.onInstall}>
            {t('settings.filee.engines.action.install')}
          </Button>
        ) : null}
        {!installing && engine.status === 'installed' ? (
          <Button danger size="small" icon={<DeleteOutlined />} loading={pending} onClick={props.onRemove}>
            {t('settings.filee.engines.action.remove')}
          </Button>
        ) : null}
        {!installing && engine.status === 'owncopy' ? (
          <Button size="small" icon={<DeleteOutlined />} disabled title={t('settings.filee.engines.owncopyHint')}>
            {t('settings.filee.engines.action.remove')}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

export default FileeEngineRow
