import { t } from '../i18n'
import type { TeamTaskDetailLine } from '../utils/teamTaskTree'
import type { SubagentFlowRow } from '../utils/teamTaskFlow'

// 任务详情展开区属性：字段行列表 + 可选的子代理流水
interface TeamTaskDetailProps {
  // 字段行（标签 + 值行）
  rows: TeamTaskDetailLine[]
  // 子代理流水（最后几条 tool/note 步骤）；null 表示没拉到映射或拉取中，整节隐藏
  flow?: SubagentFlowRow[] | null
}

// 任务卡展开详情：字段行逐条渲染；有子代理流水时追加「子代理流水」小节（失败的行标红）
export default function TeamTaskDetail({ rows, flow }: TeamTaskDetailProps) {
  // 流水行：没传、为空数组（没映射/拉取失败）时整节隐藏
  const flowRows = flow ?? []
  // 没有可显示的字段时整块隐藏
  if (!rows.length && !flowRows.length) return null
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
      {flowRows.length > 0 && (
        <div className="team-task-detail-row">
          <span className="team-task-detail-label">{t('子代理流水')}</span>
          <div className="team-task-detail-value">
            {flowRows.map((row, index) => (
              // 流水按顺序渲染，标题可能重复（同名工具多次调用），用序号作 key
              <div key={`${index}-${row.title}`} className={row.failed ? 'team-flow-row bad' : 'team-flow-row'}>
                <span className="team-flow-title">{row.title}</span>
                <span className="team-flow-status">{row.statusLabel}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
