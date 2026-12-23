// info 转换内核 · 内容美化卡片
// info 默认关闭；与格式清洗互斥；无可用美化模型时开关不可开启，标签与开关保持同一行

import { Switch } from 'antd'
import type { TFunction } from '../../../../../i18n/types'

// info 卡片属性
interface FileeBeautifyCardProps {
  /** 是否已启用 */
  enabled: boolean
  /** 是否存在可用的内容美化模型 */
  configured: boolean
  /** 实际生效的模型展示名 */
  modelLabel: string
  /** 是否继承 formatClean/会话/全局默认模型 */
  inherited: boolean
  /** 是否保存中 */
  saving: boolean
  /** 翻译函数 */
  t: TFunction
  /** 切换开关 */
  onToggle: (next: boolean) => void
}

// info 内容美化卡片
export function FileeBeautifyCard(props: FileeBeautifyCardProps) {
  const { enabled, configured, modelLabel, inherited, saving, t, onToggle } = props
  const disabled = !configured || saving
  return (
    <section className="ref-settings-section">
      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-title">{t('settings.filee.beautify.title')}</div>
        <p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
          {t('settings.filee.beautify.desc')}
        </p>
        <div className="ref-filee-clean-row">
          <span className="ref-filee-clean-label">{t('settings.filee.beautify.enable')}</span>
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
              ? t('settings.filee.beautify.modelInherited', { model: modelLabel })
              : t('settings.filee.beautify.model', { model: modelLabel })
            : t('settings.filee.beautify.notConfigured')}
        </p>
      </div>
    </section>
  )
}

export default FileeBeautifyCard
