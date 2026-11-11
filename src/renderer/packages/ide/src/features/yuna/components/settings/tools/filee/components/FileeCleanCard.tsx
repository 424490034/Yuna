// info 转换内核 · 格式清洗卡片
// info 默认关闭；无可用格式清洗模型时开关不可开启，标签与开关保持同一行

import { Switch } from 'antd'
import type { TFunction } from '../../../../../i18n/types'

// info 卡片属性
interface FileeCleanCardProps {
  /** 是否已启用 */
  enabled: boolean
  /** 是否存在可用的格式清洗模型 */
  configured: boolean
  /** 实际生效的模型展示名 */
  modelLabel: string
  /** 是否继承会话/全局默认模型 */
  inherited: boolean
  /** 是否保存中 */
  saving: boolean
  /** 翻译函数 */
  t: TFunction
  /** 切换开关 */
  onToggle: (next: boolean) => void
}

// info 格式清洗卡片
export function FileeCleanCard(props: FileeCleanCardProps) {
  const { enabled, configured, modelLabel, inherited, saving, t, onToggle } = props
  const disabled = !configured || saving
  return (
    <section className="ref-settings-section">
      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-title">{t('settings.filee.clean.title')}</div>
        <p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
          {t('settings.filee.clean.desc')}
        </p>
        <div className="ref-filee-clean-row">
          <span className="ref-filee-clean-label">{t('settings.filee.clean.enable')}</span>
          <Switch
            checked={enabled}
            disabled={disabled}
            loading={saving}
            onChange={(next) => onToggle(next)}
          />
        </div>
        <p className="ref-settings-field-hint">
          {configured
            ? inherited
              ? t('settings.filee.clean.modelInherited', { model: modelLabel })
              : t('settings.filee.clean.model', { model: modelLabel })
            : t('settings.filee.clean.notConfigured')}
        </p>
      </div>
    </section>
  )
}

export default FileeCleanCard
