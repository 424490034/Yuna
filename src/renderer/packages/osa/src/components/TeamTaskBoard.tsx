import { useCallback, useEffect, useMemo, useState } from 'react'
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
  shouldRefreshTeamBoard,
  taskDetailLines,
  type OwnerPathContext,
} from '../utils/teamTaskTree'

// Team Core 的 team.snapshot 响应
interface TeamSnapshotResponse {
  // 是否成功
  ok: boolean
  // 任务板快照（任务列表可能缺省）
  snapshot?: { tasks?: TeamTaskView[] }
  // 失败原因
  error?: string
}

// preload 在 window.electron.saTeam 上暴露的团队任务通道
interface TeamTaskBridge {
  // 通用团队动作（这里只调用 team.snapshot）
  invoke: (action: string, env: unknown) => Promise<TeamSnapshotResponse>
  // 订阅团队事件帧；旧版 preload 可能没有
  subscribe?: (listener: (frame: unknown) => void) => () => void
}

// 任务板属性
interface TeamTaskBoardProps {
  // 当前群聊：决定团队命名空间、成员顺序与协调者
  chat: Chat
}

// 读取当前窗口的团队任务 IPC 桥（普通网页或旧 preload 可能没有）
function getTeamTaskBridge(): TeamTaskBridge | undefined {
  return (window as unknown as { electron?: { saTeam?: TeamTaskBridge } }).electron?.saTeam
}

// 右侧栏只读团队任务板：树形展示 Team Core 快照，随任务事件自动刷新
export default function TeamTaskBoard({ chat }: TeamTaskBoardProps) {
  // 全部 Bot，用于把普通 owner 的 Bot id 附上真实名字
  const bots = useStore((state) => state.bots)
  // 最近一次成功拉取的任务列表
  const [tasks, setTasks] = useState<TeamTaskView[]>([])
  // 是否有请求进行中（按钮禁用与 loading 文案用）
  const [loading, setLoading] = useState(true)
  // 错误文案；空串表示没有错误
  const [error, setError] = useState('')
  // 刷新序号：初次加载、手动刷新与团队事件都靠它触发下一次拉取
  const [reloadTick, setReloadTick] = useState(0)
  // 展开详情的任务编号集合：允许多张卡同时展开
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set<string>())
  // 本群在 Team Core 里的团队命名空间
  const teamId = `sa-group:${chat.id}`

  // 切换群聊时清空展开状态，避免同名任务编号把旧展开带到新群
  useEffect(() => { setExpandedIds(new Set<string>()) }, [teamId])

  // 订阅本团队任务事件：帧属于本团队且 type 以 team/ 开头时增加刷新序号
  useEffect(() => {
    const bridge = getTeamTaskBridge()
    if (!bridge?.subscribe) return undefined
    return bridge.subscribe((frame) => {
      if (shouldRefreshTeamBoard(frame, teamId)) setReloadTick((tick) => tick + 1)
    })
  }, [teamId])

  // 拉取任务板快照：teamId 变化或刷新序号变化时重新执行，卸载或重跑后丢弃过期响应
  useEffect(() => {
    // 本轮请求是否仍然有效
    let active = true
    setLoading(true)
    setError('')
    const bridge = getTeamTaskBridge()
    if (!bridge) {
      setTasks([])
      setError(t('当前窗口没有团队任务接口：请从桌面端打开本群查看。'))
      setLoading(false)
      return undefined
    }
    bridge
      .invoke('team.snapshot', { teamId, actorId: 'lead', payload: {} })
      .then((response) => {
        if (!active) return
        if (response?.ok) {
          const next = response.snapshot?.tasks
          setTasks(Array.isArray(next) ? next : [])
          setError('')
        } else {
          setError(response?.error || t('读取团队任务失败'))
        }
      })
      .catch((reason: unknown) => {
        if (!active) return
        setError(reason instanceof Error && reason.message ? reason.message : t('读取团队任务失败'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [teamId, reloadTick])

  // 手动刷新：只增加刷新序号，请求期间按钮禁用防重复
  const refresh = useCallback(() => setReloadTick((tick) => tick + 1), [])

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
    <div className="panel-body team-board" aria-busy={loading}>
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
          {nodes.map(({ task, depth }) => {
            // owner 路径：sub 子代理显示为 member-N / sub-N，未认领为空串
            const owner = task.owner ? formatOwnerPath(task.owner, ownerContext) : ''
            // 依赖文案，无依赖为空串
            const deps = formatTeamTaskDependencies(task.dependsOn)
            // title 上的完整活动时间
            const fullTime = formatTeamTaskTime(task.updatedAt)
            // 人可读的最近活动时间
            const activity = formatTeamTaskActivityTime(task.updatedAt, now)
            // 展开状态：点击卡头切换，多个任务可同时展开
            const open = expandedIds.has(task.id)
            return (
              <li key={task.id} className="team-task-node" data-depth={Math.min(depth, 8)}>
                <div className={`team-task-card${open ? ' is-open' : ''}`}>
                  <button
                    type="button"
                    className="team-task-toggle"
                    onClick={(event) => toggleExpand(task.id, event.currentTarget.closest('li'))}
                    aria-expanded={open}
                    title={t(open ? '收起详情' : '展开详情')}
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
                  {open && <TeamTaskDetail rows={taskDetailLines(task, tasks, ownerContext)} />}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
