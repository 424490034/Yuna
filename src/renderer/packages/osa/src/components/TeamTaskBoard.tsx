import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Chat } from '../types'
import { useStore } from '../store'
import { t } from '../i18n'
import { Icon } from '../icons'
import TeamMemberPortrait from './TeamMemberPortrait'
import TeamTaskNode from './TeamTaskNode'
import { flattenTeamTaskTree, memberWorkloadRows, type OwnerPathContext } from '../utils/teamTaskTree'
import { fetchSubagentFlow, type SubagentFlowRow } from '../utils/teamTaskFlow'
import { takeTeamTaskFocus } from '../utils/teamTaskFocus'
import { archiveCompletedTeamTasks, exportTeamWeeklyReport } from '../utils/teamBoardActions'
import { useTeamBoardSnapshot } from '../hooks/useTeamBoardSnapshot'

// 任务板属性
interface TeamTaskBoardProps {
  // 当前群聊：决定团队命名空间、成员顺序与协调者
  chat: Chat
}

// 右侧栏只读团队任务板：树形展示 Team Core 快照，随任务事件自动刷新
export default function TeamTaskBoard({ chat }: TeamTaskBoardProps) {
  // 快照状态机：任务列表 / loading / 错误文案 / 手动刷新（事件订阅也在里面）
  const { tasks, stats, loading, error, refresh } = useTeamBoardSnapshot(chat)
  // 全部 Bot，用于把普通 owner 的 Bot id 附上真实名字
  const bots = useStore((state) => state.bots)
  // 展开详情的任务编号集合：允许多张卡同时展开
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set<string>())
  // 子代理流水（task id → 最后几条 tool/note 步骤）；空数组与缺键都不显示
  const [flows, setFlows] = useState<Record<string, SubagentFlowRow[]>>({})
  // 待定位的任务编号：从消息里的任务引用跳转来时，等快照里出现该任务再展开并滚动
  const [focusId, setFocusId] = useState('')
  // 头部动作进行中的动作（'' 空闲；归档/导出期间按钮禁用防重复）
  const [actionBusy, setActionBusy] = useState<'' | 'archive' | 'report'>('')
  // 头部动作的反馈文案与类型（null 不显示）
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  // 任务板容器：定位时在里面找对应卡片
  const boardRef = useRef<HTMLDivElement>(null)
  // 本群在 Team Core 里的团队命名空间
  const teamId = `sa-group:${chat.id}`

  // 切换群聊时清空展开状态与流水缓存；挂载时接住点击消息徽标暂存的定位编号
  useEffect(() => {
    setExpandedIds(new Set<string>())
    setFlows({})
    setNotice(null)
    setActionBusy('')
    // 待定位的任务编号：任务板挂载前点徽标时由消息组件暂存
    const pending = takeTeamTaskFocus()
    if (pending) setFocusId(pending)
  }, [teamId])

  // 任务板已打开时监听定位事件：点击消息里的任务编号直接传给正在显示的看板
  useEffect(() => {
    const handler = (event: Event) => {
      // 事件详情：要定位的任务编号
      const taskId = (event as CustomEvent<{ taskId?: unknown }>).detail?.taskId
      if (typeof taskId === 'string' && taskId) setFocusId(taskId)
    }
    window.addEventListener('osa-open-team-board', handler)
    return () => window.removeEventListener('osa-open-team-board', handler)
  }, [])

  // 快照里出现目标任务后展开并滚动过去；加载完仍找不到（已删除/不在本群）就静默放弃
  useEffect(() => {
    if (!focusId || loading) return
    if (!tasks.some((task) => task.id === focusId)) {
      setFocusId('')
      return
    }
    setExpandedIds((prev) => (prev.has(focusId) ? prev : new Set(prev).add(focusId)))
    // 对应任务卡：用 data-task-id 精确定位（任务编号只由字母数字与连字符组成）
    const card = boardRef.current?.querySelector<HTMLElement>(`li[data-task-id="${focusId}"]`)
    if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    setFocusId('')
  }, [focusId, tasks, loading])

  // 展开的卡片按需拉「子代理流水」：只看 in_progress / completed 的任务，同一张卡只拉一次
  useEffect(() => {
    // 本轮拉取是否仍然有效（群聊切换、收起后丢弃过期响应）
    let active = true
    for (const id of expandedIds) {
      const status = tasks.find((task) => task.id === id)?.status
      if (status !== 'in_progress' && status !== 'completed') continue
      if (flows[id]) continue
      fetchSubagentFlow(id).then((rows) => {
        // 没有映射或拉取失败时记空结果，避免重复打接口
        if (active) setFlows((prev) => (prev[id] ? prev : { ...prev, [id]: rows }))
      })
    }
    return () => {
      active = false
    }
  }, [expandedIds, tasks, flows])

  // 点击卡头：切换展开/收起；展开时把卡片平滑滚进视口（block: nearest 只在不可见时才滚）
  const toggleExpand = useCallback((taskId: string, card: HTMLElement | null) => {
    // 目标状态：当前未展开则展开并滚动定位，否则收起不滚动
    const willExpand = !expandedIds.has(taskId)
    const next = new Set(expandedIds)
    if (willExpand) next.add(taskId)
    else next.delete(taskId)
    setExpandedIds(next)
    // 展开才滚动；jsdom 等环境没有 scrollIntoView 时跳过
    if (willExpand && card && typeof card.scrollIntoView === 'function') {
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [expandedIds])

  // 归档已完成任务：请求期间按钮禁用，成功提示条数并刷新任务板
  const archiveDone = useCallback(async () => {
    if (actionBusy) return
    setActionBusy('archive')
    setNotice(null)
    // 归档结果：归档条数或失败原因
    const result = await archiveCompletedTeamTasks(chat.id)
    if (result.ok) {
      setNotice({ kind: 'ok', text: result.archived > 0 ? t('已归档 {n} 个已完成任务', { n: result.archived }) : t('没有可归档的已完成任务') })
      refresh()
    } else {
      setNotice({ kind: 'error', text: result.error })
    }
    setActionBusy('')
  }, [actionBusy, chat.id, refresh])

  // 导出本周周报：请求期间按钮禁用，成功后浏览器下载 Markdown
  const exportWeekly = useCallback(async () => {
    if (actionBusy) return
    setActionBusy('report')
    setNotice(null)
    // 导出结果：失败原因（空串为成功）
    const result = await exportTeamWeeklyReport(chat.id)
    setNotice(result.ok ? { kind: 'ok', text: t('本周周报已开始下载') } : { kind: 'error', text: result.error })
    setActionBusy('')
  }, [actionBusy, chat.id])

  // 扁平化的树：已过滤墓碑任务，孤儿与环提升为顶层
  const nodes = useMemo(() => flattenTeamTaskTree(tasks), [tasks])

  // 是否有可归档的已完成任务：没有时禁用归档按钮
  const hasCompleted = useMemo(() => tasks.some((task) => task.status === 'completed'), [tasks])

  // owner 路径格式化上下文：成员顺序与协调者取自群聊，真实名字取自 Bot 列表
  const ownerContext = useMemo<OwnerPathContext>(() => {
    // Bot id → 真实名字
    const botNames: Record<string, string> = {}
    for (const bot of bots) botNames[String(bot.id)] = bot.name
    return { memberIds: chat.bot_ids, leadId: chat.lead, botNames }
  }, [bots, chat.bot_ids, chat.lead])

  // 成员负载行：每人「进行中 n · 待认领 m」（调度员派活前一眼看负载）
  const workload = useMemo(() => memberWorkloadRows(tasks, ownerContext), [tasks, ownerContext])

  // 文案里的任务数按顶层与子任务的总数统计
  const summary = loading
    ? t('正在同步团队任务…')
    : nodes.length
      ? t('只读 · 共 {n} 个任务 · 随任务变化自动刷新', { n: nodes.length })
      : t('只读 · 随任务变化自动刷新')

  // 最近活动时间按本次渲染时刻计算，完整时间放到 title 里
  const now = Date.now()

  return (
    <div className="panel-body team-board" aria-busy={loading} ref={boardRef}>
      <div className="team-board-head">
        <div className="team-board-heading">
          <span className="team-board-title">{t('团队任务板')}</span>
          <span className="muted small">{summary}</span>
        </div>
        <div className="team-board-actions">
          <button
            type="button"
            className="team-board-icon"
            onClick={() => void archiveDone()}
            disabled={loading || actionBusy !== '' || !hasCompleted}
            title={t('归档已完成任务')}
            aria-label={t('归档已完成任务')}
            aria-busy={actionBusy === 'archive'}
          >
            <Icon name="archive" size={14} />
          </button>
          <button
            type="button"
            className="team-board-icon"
            onClick={() => void exportWeekly()}
            disabled={loading || actionBusy !== ''}
            title={t('导出本周周报')}
            aria-label={t('导出本周周报')}
            aria-busy={actionBusy === 'report'}
          >
            <Icon name="download" size={14} />
          </button>
          <button
            type="button"
            className="team-board-refresh"
            onClick={refresh}
            disabled={loading}
            title={loading ? t('正在刷新团队任务') : t('刷新团队任务')}
            aria-label={loading ? t('正在刷新团队任务') : t('刷新团队任务')}
            aria-busy={loading}
          >
            <Icon name="refresh" size={14} />
          </button>
        </div>
      </div>

      {notice && <div className={`team-board-notice ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</div>}

      {workload.length > 0 && (
        <div className="team-workload" aria-label={t('成员负载')}>
          {workload.map(({ label, doing, pending }) => (
            <span key={label} className="team-workload-item">
              <span className="team-workload-name">{label}</span>
              <span className={doing > 0 ? 'team-workload-doing' : 'muted'}>{t('进行中 {n}', { n: doing })}</span>
              <span className={pending > 0 ? 'team-workload-pending' : 'muted'}>{t('待认领 {n}', { n: pending })}</span>
            </span>
          ))}
        </div>
      )}

      <TeamMemberPortrait stats={stats} ownerContext={ownerContext} />

      {error && <div className="team-board-state error" role="alert">{error}</div>}
      {loading && !nodes.length && !error && <div className="team-board-state" role="status">{t('正在加载团队任务…')}</div>}
      {!loading && !error && !nodes.length && (
        <div className="team-board-state">{t('还没有团队任务。协调者创建任务后，这里会按父子层级显示。')}</div>
      )}

      {nodes.length > 0 && (
        <ul className="team-task-list">
          {nodes.map(({ task, depth }) => (
            <TeamTaskNode
              key={task.id}
              task={task}
              tasks={tasks}
              depth={depth}
              ownerContext={ownerContext}
              now={now}
              expanded={expandedIds.has(task.id)}
              onToggle={toggleExpand}
              flow={flows[task.id] ?? null}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
