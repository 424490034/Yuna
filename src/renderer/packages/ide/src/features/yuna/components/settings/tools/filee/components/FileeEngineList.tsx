// info 转换引擎列表
// info 卡片容器：标题、说明、磁盘提示与逐引擎行

import { Spin } from 'antd'
import type { TFunction } from '../../../../../i18n/types'
import { FileeEngineRow } from './FileeEngineRow'
import { engineLabel } from '../fileeFormat'
import type { FileeEnginesSnapshot } from '../filee.types'

// info 列表属性
interface FileeEngineListProps {
  /** 引擎快照 */
  snapshot: FileeEnginesSnapshot | null
  /** 是否加载中 */
  loading: boolean
  /** 正在执行操作的引擎 id */
  pendingEngineId: string | null
  /** 翻译函数 */
  t: TFunction
  /** 安装引擎 */
  onInstall: (engineId: string) => void
  /** 移除引擎 */
  onRemove: (engineId: string, engineName: string) => void
  /** 取消安装 */
  onCancel: (engineId: string) => void
}

// info 转换引擎列表
export function FileeEngineList(props: FileeEngineListProps) {
  const { snapshot, loading, pendingEngineId, t } = props
  // info ffmpeg 下载入口已迁到本地模型：未安装时不展示，已由外部提供（owncopy/installed）时仅作展示
  const engines = (snapshot?.engines ?? []).filter(
    (engine) => engine.id !== 'ffmpeg' || engine.status !== 'notinstalled',
  )
  const installing = snapshot?.installing ?? null

  return (
    <div className="ref-settings-agent-card ref-filee-card" data-filee-block="engines">
      <div className="ref-filee-card-head">
        <div className="ref-filee-card-title">
          {t('settings.filee.engines.title')}
          {engines.length > 0 ? <span className="ref-filee-tag ref-filee-count-tag">{engines.length}</span> : null}
        </div>
      </div>
      <p className="ref-filee-card-desc">{t('settings.filee.engines.desc')}</p>
      <p className="ref-filee-hint">{t('settings.filee.engines.ffmpegMovedHint')}</p>
      <p className="ref-filee-hint">{t('settings.filee.engines.diskHint')}</p>

      {snapshot?.error ? <p className="ref-filee-error">{snapshot.error}</p> : null}

      {loading && engines.length === 0 ? (
        <p className="ref-filee-hint">
          <Spin size="small" /> {t('settings.filee.engines.loading')}
        </p>
      ) : engines.length === 0 ? (
        <p className="ref-filee-hint">{t('settings.filee.engines.empty')}</p>
      ) : (
        <div className="ref-filee-engine-list">
          {engines.map((engine) => (
            <FileeEngineRow
              key={engine.id}
              engine={engine}
              progress={installing && installing.engineId === engine.id ? installing : null}
              pending={pendingEngineId === engine.id}
              t={t}
              onInstall={() => props.onInstall(engine.id)}
              onRemove={() => props.onRemove(engine.id, engineLabel(engine.id))}
              onCancel={() => props.onCancel(engine.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export default FileeEngineList
