// info 转换内核 · 格式清洗卡片
// info 默认关闭；未配置 formatClean 辅助模型时开关不可开启

import { Switch } from 'antd'
import type { TFunction } from '../../../../../i18n/types'

// info 卡片属性
interface FileeCleanCardProps {
  /** 是否已启用 */
  enabled: boolean
  /** 是否已配置 formatClean 辅助模型 */
  configured: boolean
  /** 当前辅助模型条目 id */
  modelId: string
  /** 是否保存中 */
  saving: boolean
  /** 翻译函数 */
  t: TFunction
  /** 切换开关 */
  onToggle: (next: boolean) => void
}

// info 格式清洗卡片
export function FileeCleanCard(props: FileeCleanCardProps) {
  const { enabled, configured, modelId, saving, t, onToggle } = props
  const disabled = !configured || saving
  return (
    <section className="ref-settings-section">
      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-title">{t('settings.filee.clean.title')}</div>
        <p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
          {t('settings.filee.clean.desc')}
        </p>
        <div className="ref-settings-field ref-settings-field--card-lead">
          <span>{t('settings.filee.clean.enable')}</span>
          <Switch
            checked={enabled}
            disabled={disabled}
            loading={saving}
            onChange={(next) => onToggle(next)}
          />
        </div>
        <p className="ref-settings-field-hint">
          {configured
            ? t('settings.filee.clean.model', { model: modelId })
            : t('settings.filee.clean.notConfigured')}
        </p>
      </div>
    </section>
  )
}

export default FileeCleanCard
