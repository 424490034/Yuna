import type { TeamTaskStatus, TeamTaskView } from '../types'

// 团队任务板树形扁平行：任务 + 相对顶层的缩进深度
export interface TeamTaskFlatNode {
  // 任务视图
  task: TeamTaskView
  // 缩进深度，0 为顶层
  depth: number
}

// owner 路径格式化所需的本群成员信息
export interface OwnerPathContext {
  // 本群成员 Bot id（保持花名册顺序）
  memberIds: Array<string | number>
  // 协调者 Bot id；为空时所有成员都按 member-N 编号
  leadId?: string | number | null
  // Bot id 到真实名字的映射，用于普通 owner 的可读展示
  botNames?: Record<string, string>
}

// 任务板事件帧里本模块关心的字段
interface TeamEventFrame {
  // 团队命名空间
  teamId?: unknown
  // 事件类型
  type?: unknown
}

// 状态到中文文案的映射
const STATUS_LABELS: Record<TeamTaskStatus, string> = {
  pending: '待认领',
  in_progress: '进行中',
  completed: '已完成',
}

// 一分钟、一小时、一天的毫秒数
const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000
// 相对时间最多展示到天，超过一周改展示完整时间
const RELATIVE_DAYS = 7

// 任务编号自然比较：task-2 排在 task-10 前面
function compareTaskIds(a: string, b: string): number {
  // 把编号拆成数字段与文本段
  const pa = a.match(/\d+|\D+/g) ?? []
  const pb = b.match(/\d+|\D+/g) ?? []
  // 逐段比较，数字段按数值比
  for (let i = 0; i < Math.min(pa.length, pb.length); i += 1) {
    // 当前段
    const x = pa[i]
    const y = pb[i]
    if (x === y) continue
    // 两段都是数字时按数值比，否则按字符序
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
      const diff = Number(x) - Number(y)
      if (diff !== 0) return diff
    } else if (x < y) {
      return -1
    } else {
      return 1
    }
  }
  // 前缀相同时段数少的排前
  return pa.length - pb.length
}

// 同层任务排序：创建时间早的在前，再按任务编号自然序
function compareTasks(a: TeamTaskView, b: TeamTaskView): number {
  // 缺失创建时间时排到有时间的后面
  const at = typeof a.createdAt === 'number' ? a.createdAt : Number.MAX_SAFE_INTEGER
  const bt = typeof b.createdAt === 'number' ? b.createdAt : Number.MAX_SAFE_INTEGER
  if (at !== bt) return at - bt
  return compareTaskIds(String(a.id), String(b.id))
}

// 把任务列表按 parentTaskId 组织成树并扁平化为带深度的数组
export function flattenTeamTaskTree(tasks: TeamTaskView[]): TeamTaskFlatNode[] {
  // 过滤墓碑任务，任务板只展示存活任务
  const alive = (Array.isArray(tasks) ? tasks : []).filter((task) => task && !task.deleted)
  // 任务编号到任务的索引
  const byId = new Map<string, TeamTaskView>()
  for (const task of alive) byId.set(task.id, task)
  // 所有任务按稳定顺序排列（父任务与子任务的兄弟顺序一致）
  const ordered = [...alive].sort(compareTasks)

  // 取有效的父任务编号；缺失、自身或指向怪物时返回 undefined
  const parentIdOf = (task: TeamTaskView): string | undefined => {
    const pid = task.parentTaskId
    if (!pid || pid === task.id || !byId.has(pid)) return undefined
    return pid
  }

  // 沿父链向上是否能回到自身（脏数据断环用）
  const hasCycle = (task: TeamTaskView): boolean => {
    // 已走过的任务编号（含自身）
    const seen = new Set<string>([task.id])
    // 当前向上追溯的父编号
    let pid = parentIdOf(task)
    while (pid) {
      if (seen.has(pid)) return true
      seen.add(pid)
      const parent = byId.get(pid)
      if (!parent) return false
      pid = parentIdOf(parent)
    }
    return false
  }

  // 父任务编号到有序子任务列表
  const children = new Map<string, TeamTaskView[]>()
  // 顶层任务（含父任务缺失的孤儿与断开的环）
  const roots: TeamTaskView[] = []
  for (const task of ordered) {
    // 参与环的任务统一提升为顶层，避免重复或无限递归
    const pid = hasCycle(task) ? undefined : parentIdOf(task)
    if (pid) {
      const siblings = children.get(pid) ?? []
      siblings.push(task)
      children.set(pid, siblings)
    } else {
      roots.push(task)
    }
  }

  // 扁平化结果
  const flat: TeamTaskFlatNode[] = []
  // 已输出的任务编号，防御重复 id 与脏数据
  const visited = new Set<string>()
  // 先序遍历：先父任务，再其子任务
  const visit = (task: TeamTaskView, depth: number): void => {
    if (visited.has(task.id)) return
    visited.add(task.id)
    flat.push({ task, depth })
    for (const child of children.get(task.id) ?? []) visit(child, depth + 1)
  }
  for (const root of roots) visit(root, 0)
  // 兜底补上未被遍历到的任务，保证不丢数据
  for (const task of ordered) {
    if (!visited.has(task.id)) {
      visited.add(task.id)
      flat.push({ task, depth: 0 })
    }
  }
  return flat
}

// 把成员 Bot id 换算成花名册称呼：协调者为 lead，其余从 member-1 递增
function memberLabel(id: string, context: OwnerPathContext): string | undefined {
  // 成员 id 统一转成字符串比较
  const ids = context.memberIds.map((value) => String(value))
  if (!ids.includes(id)) return undefined
  if (context.leadId !== undefined && context.leadId !== null && String(context.leadId) === id) return 'lead'
  // 非协调者成员按出现顺序编号
  let seq = 0
  for (const memberId of ids) {
    if (context.leadId !== undefined && context.leadId !== null && String(context.leadId) === memberId) continue
    seq += 1
    if (memberId === id) return `member-${seq}`
  }
  return undefined
}

// 格式化 owner 路径：sub:<BotId>/sub-N → member-N / sub-N，普通 Bot id 映射为成员称呼
export function formatOwnerPath(owner: string | null | undefined, context: OwnerPathContext): string {
  // 空 owner 交给界面显示未认领
  const raw = owner === null || owner === undefined ? '' : String(owner).trim()
  if (!raw) return ''

  // 子代理路径：只翻译首段根成员 id，后续 sub 段原样保留
  if (raw.startsWith('sub:')) {
    const [rootId, ...rest] = raw.slice(4).split('/')
    const label = rootId ? memberLabel(rootId, context) : undefined
    if (!label || rest.some((segment) => !segment)) return raw
    return [label, ...rest].join(' / ')
  }

  // 普通 owner：Bot id 换算成成员称呼，并尽量附上真实名字
  const label = memberLabel(raw, context)
  if (label) {
    const name = context.botNames?.[raw]?.trim()
    return name && name !== label ? `${label}（${name}）` : label
  }
  return raw
}

// 状态值转中文文案，未知状态原样返回
export function formatTeamTaskStatus(status: TeamTaskStatus | string): string {
  return STATUS_LABELS[status as TeamTaskStatus] ?? String(status)
}

// 依赖列表转展示文案：依赖 task-1、task-2；无依赖返回空串
export function formatTeamTaskDependencies(dependsOn: readonly string[] | null | undefined): string {
  // 过滤空编号后拼接
  const ids = (dependsOn ?? [])
    .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    .map((id) => id.trim())
  return ids.length ? `依赖 ${ids.join('、')}` : ''
}

// 时间戳格式化为本地完整时间：YYYY-MM-DD HH:mm:ss
export function formatTeamTaskTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return ''
  const date = new Date(timestamp)
  // 两位补零
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

// 最近活动时间的人可读文案：刚刚 / N 分钟前 / N 小时前 / N 天前 / 完整时间
export function formatTeamTaskActivityTime(updatedAt: number, now: number = Date.now()): string {
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) return '未知时间'
  const diff = now - updatedAt
  // 时间在未来或数据异常时直接展示完整时间
  if (diff < 0) return formatTeamTaskTime(updatedAt)
  if (diff < MINUTE_MS) return '刚刚'
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)} 分钟前`
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)} 小时前`
  if (diff < RELATIVE_DAYS * DAY_MS) return `${Math.floor(diff / DAY_MS)} 天前`
  return formatTeamTaskTime(updatedAt)
}

// 判断 IPC 事件帧是否应触发本团队任务板刷新
export function shouldRefreshTeamBoard(frame: unknown, teamId: string): boolean {
  if (!frame || typeof frame !== 'object') return false
  const { teamId: frameTeamId, type } = frame as TeamEventFrame
  if (frameTeamId !== teamId) return false
  return typeof type === 'string' && type.startsWith('team/')
}

// 成员负载行：称呼 + 进行中数 + 待认领数
export interface TeamWorkloadRow {
  // 成员称呼（lead / member-N（真名））
  label: string
  // 该成员进行中的任务数（含其子代理）
  doing: number
  // 该成员名下待认领的任务数
  pending: number
}

// 按任务快照汇总每个成员的负载：owner 归一化到根成员（sub:x/y 记到根 x 头上），未认领不归属个人
export function memberWorkloadRows(tasks: TeamTaskView[], context: OwnerPathContext): TeamWorkloadRow[] {
  // 根成员 id → 计数
  const byOwner = new Map<string, { doing: number; pending: number }>()
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (!task || task.deleted || task.parentTaskId) continue
    const owner = task.owner ?? ''
    if (!owner) continue
    // 子代理路径归到根成员
    const root = owner.startsWith('sub:') ? owner.slice(4).split('/')[0] : owner
    const row = byOwner.get(root) ?? { doing: 0, pending: 0 }
    if (task.status === 'in_progress') row.doing += 1
    else if (task.status === 'pending') row.pending += 1
    byOwner.set(root, row)
  }
  // 按花名册顺序输出，只列有任务的成员
  const rows: TeamWorkloadRow[] = []
  for (const id of context.memberIds.map((v) => String(v))) {
    const row = byOwner.get(id)
    if (!row || (row.doing === 0 && row.pending === 0)) continue
    const label = formatOwnerPath(id, context) || id
    rows.push({ label, doing: row.doing, pending: row.pending })
  }
  return rows
}

// 任务详情展开区的一行：标签 + 值行列表（值可能多行或多条）
export interface TeamTaskDetailLine {
  // 字段标签（中文原文，界面渲染时过 t() 查英文）
  label: string
  // 值行：多条逐行显示；整块文本（详情原文）只有一条
  lines: string[]
}

// 整理任务卡的展开详情行：详情全文、创建者、创建时间、写范围、依赖（附当前状态）
export function taskDetailLines(
  task: TeamTaskView,
  tasks: TeamTaskView[],
  context: OwnerPathContext,
): TeamTaskDetailLine[] {
  // 展开行结果，按展示顺序追加
  const rows: TeamTaskDetailLine[] = []
  // 详情原文整块展示：保留内部换行，只去掉首尾空白
  const detail = typeof task.detail === 'string' ? task.detail.trim() : ''
  if (detail) rows.push({ label: '详情', lines: [detail] })
  // 创建者：身份串按花名册换算成成员称呼，缺失时兜底未记录
  const creator = task.createdBy ? formatOwnerPath(task.createdBy, context) : ''
  rows.push({ label: '创建者', lines: [creator || '未记录'] })
  // 创建时间：有效时间戳格式化为完整时间，缺失或异常兜底未知时间
  const createdAt = typeof task.createdAt === 'number' && task.createdAt > 0 ? formatTeamTaskTime(task.createdAt) : ''
  rows.push({ label: '创建时间', lines: [createdAt || '未知时间'] })
  // 写范围：逐条列出非空且不重复的条目，整条为空则不显示本行
  const scopes = Array.from(new Set(
    (Array.isArray(task.writeScopes) ? task.writeScopes : [])
      .map((scope) => String(scope).trim())
      .filter((scope) => scope.length > 0),
  ))
  if (scopes.length > 0) rows.push({ label: '写范围', lines: scopes })
  // 依赖：逐条显示并去重，从任务列表查出当前状态；墓碑/缺失的依赖按状态未知处理
  const depIds = Array.from(new Set(
    (task.dependsOn ?? [])
      .map((id) => String(id).trim())
      .filter((id) => id.length > 0),
  ))
  if (depIds.length > 0) {
    // 存活任务索引：已删除任务的状态不可信，按缺失对待
    const alive = new Map<string, TeamTaskView>()
    for (const item of Array.isArray(tasks) ? tasks : []) {
      if (item && !item.deleted) alive.set(item.id, item)
    }
    rows.push({
      label: '依赖',
      lines: depIds.map((id) => {
        // 查依赖当前状态：查不到（已删除或不存在）显示状态未知
        const found = alive.get(id)
        return `${id} · ${found ? formatTeamTaskStatus(found.status) : '状态未知'}`
      }),
    })
  }
  return rows
}
