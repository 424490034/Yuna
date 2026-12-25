// 子代理流水（R2.4）：任务板展开详情里按需拉取的「子代理做了什么」。
// Team Core 子任务编号（task-1）与 osa 数字任务原本没有关联，映射由服务端 team_task_map 维护；
// fetch 全部静默失败：没派过子代理是常态，不能影响任务板既有展示。
import { api } from '../store'
import { t } from '../i18n'

// 流水一行：做什么（标题）+ 做成什么样
export interface SubagentFlowRow {
  // 步骤标题：工具名 / 提示摘要
  title: string
  // 状态文案（已翻译）；失败的行界面标红
  statusLabel: string
  // 服务端原始状态：error / rejected 标红用
  failed: boolean
  // 是否还在执行（running / waiting）：界面提示进行中
  running: boolean
}

// /api/team/map/{team_task} 的响应形状
interface TaskMapResponse {
  // 对应的 osa 数字任务 id
  osaTask?: number
}

// /api/tasks/{task_id} 的响应形状（只用 steps；详情字段这里不需要）
interface TaskDetailResponse {
  // 任务过程步骤（osa 的 task_steps）
  steps?: Array<{ kind?: string; title?: string; status?: string }>
}

// fetch 的防御包装：jsdom 等环境可能没有 fetch，直接按没有映射处理
async function safeApi<T>(path: string): Promise<T | null> {
  if (typeof fetch !== 'function') return null
  try {
    return await api<T>(path)
  } catch {
    // 404（没派过子代理）与网络错误都静默
    return null
  }
}

// 步骤状态的人可读文案：与任务卡状态徽章同口径
function stepStatusLabel(status: string): string {
  if (status === 'running' || status === 'waiting') return t('运行中')
  if (status === 'done') return t('已完成')
  if (status === 'error') return t('失败')
  if (status === 'rejected') return t('已拒绝')
  if (status === 'cancelled') return t('已取消')
  if (status === 'interrupted') return t('已中断')
  return status
}

// 过滤出流水关心的步骤（kind=tool/note），并整理成展示行；最多保留末尾 n 条
export function pickFlowSteps(steps: TaskDetailResponse['steps'], max: number = 5): SubagentFlowRow[] {
  const rows = (Array.isArray(steps) ? steps : [])
    .filter((s) => s?.kind === 'tool' || s?.kind === 'note')
    .map((s) => ({
      // 标题兜底占位：空标题的步骤给「步骤」
      title: (s.title ?? '').trim() || t('步骤'),
      // 状态兜底 unknown：文案直出原文
      statusLabel: stepStatusLabel((s.status ?? '').trim() || 'unknown'),
      failed: s.status === 'error' || s.status === 'rejected',
      running: s.status === 'running' || s.status === 'waiting',
    }))
  return rows.slice(Math.max(rows.length - max, 0))
}

// 子代理流水加载结果：没有映射 / 拉不到时 rows 为空，界面整节隐藏
export async function fetchSubagentFlow(teamTask: string, max: number = 5): Promise<SubagentFlowRow[]> {
  const id = teamTask.trim()
  if (!id) return []
  // 先查映射：404 表示这个任务没派过子代理
  const map = await safeApi<TaskMapResponse>(`/api/team/map/${encodeURIComponent(id)}`)
  const osaTask = map?.osaTask
  if (!osaTask || !Number.isFinite(osaTask) || osaTask <= 0) return []
  // 再拉任务过程，取最后 n 条 tool/note 步骤
  const detail = await safeApi<TaskDetailResponse>(`/api/tasks/${osaTask}`)
  return pickFlowSteps(detail?.steps, max)
}
