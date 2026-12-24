import { t } from '../i18n'
import type { TeamTaskDetailLine } from '../utils/teamTaskTree'

// 任务详情展开区属性：字段行列表
interface TeamTaskDetailProps {
  // 字段行（标签 + 值行）
  rows: TeamTaskDetailLine[]
}

// 任务卡展开详情：字段行逐条渲染；标签走 i18n，值按原文展示（数据不作翻译）
export default function TeamTaskDetail({ rows }: TeamTaskDetailProps) {
  // 没有可显示的字段时整块隐藏
  if (!rows.length) return null
  return (
    <div className="team-task-detail">
      {rows.map((row) => (
        // 标签在同一张卡内唯一，直接作 key
        <div key={row.label} className="team-task-detail-row">
          <span className="team-task-detail-label">{t(row.label)}</span>
          <div className="team-task-detail-value">
            {row.lines.map((line) => (
              // 值行按原文渲染，列表条目用自身文本作 key
              <div key={line}>{line}</div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
