import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Chat, TeamTaskView } from '../types'
import { t } from '../i18n'
import { shouldRefreshTeamBoard } from '../utils/teamTaskTree'
import type { TeamMemberStat } from '../utils/teamMemberStats'
import { getTeamTaskBridge } from '../utils/teamBridge'

// Team Core 的 team.snapshot / team.stats 响应
interface TeamSnapshotResponse {
  ok: boolean
  snapshot?: { tasks?: TeamTaskView[] }
  stats?: TeamMemberStat[]
  error?: string
}

// 任务板快照加载的返回
export interface TeamBoardSnapshot {
  // 最近一次成功拉取的任务列表
  tasks: TeamTaskView[]
  // 成员画像：每成员任务计数与最近任务（team.stats；失败时为空数组，不影响任务板）
  stats: TeamMemberStat[]
  // 是否有请求进行中（按钮禁用与 loading 文案用）
  loading: boolean
  // 错误文案；空串表示没有错误
  error: string
  // 手动刷新：请求期间界面按钮禁用防重复
  refresh: () => void
}

// 任务板快照状态机：初次/手动/事件驱动拉取 team.snapshot，订阅本团队任务事件自动刷新
export function useTeamBoardSnapshot(chat: Chat): TeamBoardSnapshot {
  // 最近一次成功拉取的任务列表
  const [tasks, setTasks] = useState<TeamTaskView[]>([])
  // 成员画像：team.stats 返回的每成员计数与最近任务
  const [stats, setStats] = useState<TeamMemberStat[]>([])
  // 是否有请求进行中
  const [loading, setLoading] = useState(true)
  // 错误文案；空串表示没有错误
  const [error, setError] = useState('')
  // 刷新序号：初次加载、手动刷新与团队事件都靠它触发下一次拉取
  const [reloadTick, setReloadTick] = useState(0)
  // 本群在 Team Core 里的团队命名空间
  const teamId = `sa-group:${chat.id}`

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
      setStats([])
      setError(t('当前窗口没有团队任务接口：请从桌面端打开本群查看。'))
      setLoading(false)
      return undefined
    }
    bridge
      .invoke('team.snapshot', { teamId, actorId: 'lead', payload: {} })
      .then((raw) => {
        // 快照响应（team.snapshot 的返回形状）
        const response = raw as TeamSnapshotResponse | undefined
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
    // 成员画像与快照并发拉取：失败只清空画像，不拖垮任务板
    bridge
      .invoke('team.stats', { teamId, actorId: 'lead', payload: {} })
      .then((raw) => {
        // 画像响应（team.stats 的返回形状）
        const response = raw as TeamSnapshotResponse | undefined
        if (!active) return
        setStats(response?.ok && Array.isArray(response.stats) ? response.stats : [])
      })
      .catch(() => {
        if (active) setStats([])
      })
    return () => {
      active = false
    }
  }, [teamId, reloadTick])

  // 手动刷新：只增加刷新序号
  const refresh = useCallback(() => setReloadTick((tick) => tick + 1), [])
  return useMemo(() => ({ tasks, stats, loading, error, refresh }), [tasks, stats, loading, error, refresh])
}
