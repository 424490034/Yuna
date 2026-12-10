// info 转换内核 · PDF 转换引擎卡片
// info 默认开启：文档类（Office）转 PDF 时优先使用本机 LibreOffice 直转

import { Switch } from 'antd'
import type { TFunction } from '../../../../../i18n/types'

// info 卡片属性
interface FileePdfPreferCardProps {
  /** 是否已启用 */
  enabled: boolean
  /** 是否保存中 */
  saving: boolean
  /** 翻译函数 */
  t: TFunction
  /** 切换开关 */
  onToggle: (next: boolean) => void
}

// info PDF 转换引擎卡片
export function FileePdfPreferCard(props: FileePdfPreferCardProps) {
  const { enabled, saving, t, onToggle } = props
  return (
    <section className="ref-settings-section">
      <div className="ref-settings-agent-card">
        <div className="ref-settings-agent-card-title">{t('settings.filee.pdfEngine.title')}</div>
        <p className="ref-settings-agent-card-desc ref-settings-a-desc-top">
          {t('settings.filee.pdfEngine.desc')}
        </p>
        <div className="ref-filee-clean-row">
          <span className="ref-filee-clean-label">{t('settings.filee.pdfEngine.enable')}</span>
          <Switch checked={enabled} loading={saving} onChange={(next) => onToggle(next)} />
        </div>
      </div>
    </section>
  )
}

export default FileePdfPreferCard
