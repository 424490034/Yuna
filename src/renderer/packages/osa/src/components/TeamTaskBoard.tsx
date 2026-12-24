import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Chat, TeamTaskView } from '../types'
import { useStore } from '../store'
import { t } from '../i18n'
import { Icon } from '../icons'
import TeamTaskDetail from './TeamTaskDetail'
import {
  flattenTeamTaskTree,
  formatOwnerPath,
  formatTeamTaskActivityTime,
  formatTeamTaskDependencies,
  formatTeamTaskStatus,
  formatTeamTaskTime,
  memberWorkloadRows,
  taskDetailLines,
  type OwnerPathContext,
} from '../utils/teamTaskTree'
import { fetchSubagentFlow, type SubagentFlowRow } from '../utils/teamTaskFlow'
import { takeTeamTaskFocus } from '../utils/teamTaskFocus'
import { useTeamBoardSnapshot } from '../hooks/useTeamBoardSnapshot'

// 任务板属性
interface TeamTaskBoardProps {
  // 当前群聊：决定团队命名空间、成员顺序与协调者
  chat: Chat
}

// 右侧栏只读团队任务板：树形展示 Team Core 快照，随任务事件自动刷新
export default function TeamTaskBoard({ chat }: TeamTaskBoardProps) {
  // 快照状态机：任务列表 / loading / 错误文案 / 手动刷新（事件订阅也在里面）
  const { tasks, loading, error, refresh } = useTeamBoardSnapshot(chat)
  // 全部 Bot，用于把普通 owner 的 Bot id 附上真实名字
  const bots = useStore((state) => state.bots)
  // 展开详情的任务编号集合：允许多张卡同时展开
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set<string>())
  // 子代理流水（task id → 最后几条 tool/note 步骤）；空数组与缺键都不显示
  const [flows, setFlows] = useState<Record<string, SubagentFlowRow[]>>({})
  // 待定位的任务编号：从消息里的任务引用跳转来时，等快照里出现该任务再展开并滚动
  const [focusId, setFocusId] = useState('')
  // 任务板容器：定位时在里面找对应卡片
  const boardRef = useRef<HTMLDivElement>(null)
  // 本群在 Team Core 里的团队命名空间
  const teamId = `sa-group:${chat.id}`

  // 切换群聊时清空展开状态与流水缓存；挂载时接住点击消息徽标暂存的定位编号
  useEffect(() => {
    setExpandedIds(new Set<string>())
    setFlows({})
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

  // 扁平化的树：已过滤墓碑任务，孤儿与环提升为顶层
  const nodes = useMemo(() => flattenTeamTaskTree(tasks), [tasks])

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

// 单张任务卡的渲染节点：把卡头与展开详情拆出去，保持主组件精简
interface TeamTaskNodeProps {
  task: TeamTaskView
  // 全量任务列表：展开详情的依赖行要查其他任务的当前状态
  tasks: TeamTaskView[]
  depth: number
  ownerContext: OwnerPathContext
  now: number
  expanded: boolean
  onToggle: (taskId: string, card: HTMLElement | null) => void
  flow: SubagentFlowRow[] | null
}

// 一张任务卡：卡头（状态/编号/标题/owner/依赖/时间）+ 展开详情（含子代理流水）
function TeamTaskNode({ task, tasks, depth, ownerContext, now, expanded, onToggle, flow }: TeamTaskNodeProps) {
  // owner 路径：sub 子代理显示为 member-N / sub-N，未认领为空串
  const owner = task.owner ? formatOwnerPath(task.owner, ownerContext) : ''
  // 依赖文案，无依赖为空串
  const deps = formatTeamTaskDependencies(task.dependsOn)
  // title 上的完整活动时间
  const fullTime = formatTeamTaskTime(task.updatedAt)
  // 人可读的最近活动时间
  const activity = formatTeamTaskActivityTime(task.updatedAt, now)
  // 展开时渲染详情行与子代理流水
  return (
    <li className="team-task-node" data-depth={Math.min(depth, 8)} data-task-id={task.id}>
      <div className={`team-task-card${expanded ? ' is-open' : ''}`}>
        <button
          type="button"
          className="team-task-toggle"
          onClick={(event) => onToggle(task.id, event.currentTarget.closest('li'))}
          aria-expanded={expanded}
          title={t(expanded ? '收起详情' : '展开详情')}
        >
          <span className="team-task-head">
            <span className={`team-task-status s-${task.status}`}>{formatTeamTaskStatus(task.status)}</span>
            <span className="team-task-id">{task.id}</span>
            <span className="team-task-title" title={task.title}>{task.title}</span>
            <span className="team-task-rev" title={t('第 {n} 次修订', { n: task.revision })}>{`r${task.revision}`}</span>
            <Icon name="chevron" size={12} className="team-task-chevron" />
          </span>
          <span className="team-task-meta">
            <span className={owner ? 'team-task-owner' : 'team-task-owner unowned'}>
              <Icon name="bot" size={12} />
              <span>{owner || t('未认领')}</span>
            </span>
            {deps && <span className="team-task-deps">{deps}</span>}
            <span className="team-task-time" title={fullTime}>
              <Icon name="clock" size={12} />
              <span>{activity}</span>
            </span>
          </span>
        </button>
        {expanded && <TeamTaskDetail rows={taskDetailLines(task, tasks, ownerContext)} flow={flow} />}
      </div>
    </li>
  )
}
