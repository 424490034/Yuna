// info Agent 工具（builtin.filee MCP）开关卡片
// info 展示启用状态与工具数量，切换后新会话生效

import { Switch } from 'antd'
import type { TFunction } from '../../../../../i18n/types'

// info 卡片属性
interface FileeMcpCardProps {
  /** 是否已启用 */
  enabled: boolean
  /** 已挂载工具数 */
  toolCount?: number
  /** 首次列表加载中 */
  loading: boolean
  /** 是否切换中 */
  toggling: boolean
  /** 翻译函数 */
  t: TFunction
  /** 切换启用状态 */
  onToggle: (next: boolean) => void
}

// info Agent 工具开关卡片
export function FileeMcpCard(props: FileeMcpCardProps) {
  const { enabled, toolCount, loading, toggling, t } = props
  const statusClass = enabled ? 'ref-mcp-status ref-mcp-status--connected' : 'ref-mcp-status ref-mcp-status--not-started'

  return (
    <div className="ref-settings-agent-card ref-filee-card" data-filee-block="mcp">
      <div className="ref-filee-card-head">
        <div className="ref-filee-card-title">{t('settings.filee.mcp.title')}</div>
        <Switch size="small" checked={enabled} loading={toggling || loading} onChange={props.onToggle} />
      </div>
      <p className="ref-filee-card-desc">{t('settings.filee.mcp.desc')}</p>
      <div className="ref-filee-meta-row">
        <span className={statusClass}>{enabled ? t('settings.filee.mcp.enabled') : t('settings.filee.mcp.disabled')}</span>
        {enabled && toolCount !== undefined ? (
          <span className="ref-filee-tag">{t('settings.filee.mcp.toolCount', { count: toolCount })}</span>
        ) : null}
      </div>
    </div>
  )
}

export default FileeMcpCard
