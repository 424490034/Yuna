import { t } from '../i18n'
import { getTeamTaskBridge } from './teamBridge'
import { currentWeekRange, weeklyReportFileName } from './teamWeeklyReport'

// 归档已完成任务的结果
export interface ArchiveTeamTasksResult {
  ok: boolean
  // 本次归档的任务数（失败为 0）
  archived: number
  // 失败原因（成功为空串）
  error: string
}

// 归档本群已完成任务：归档后默认任务板不再显示这些任务（仍保留供周报统计）
export async function archiveCompletedTeamTasks(chatId: number): Promise<ArchiveTeamTasksResult> {
  // 窗口里的团队任务 IPC 桥
  const bridge = getTeamTaskBridge()
  if (!bridge) return { ok: false, archived: 0, error: t('当前窗口没有团队任务接口：请从桌面端打开本群查看。') }
  try {
    // team.archive 的响应：归档条数
    const raw = (await bridge.invoke('team.archive', { teamId: `sa-group:${chatId}`, actorId: 'lead', payload: {} })) as
      | { ok?: boolean; archived?: number; error?: string }
      | undefined
    if (raw?.ok) return { ok: true, archived: typeof raw.archived === 'number' ? raw.archived : 0, error: '' }
    return { ok: false, archived: 0, error: raw?.error || t('归档团队任务失败') }
  } catch (reason) {
    return { ok: false, archived: 0, error: reason instanceof Error && reason.message ? reason.message : t('归档团队任务失败') }
  }
}

// 导出周报的结果
export interface ExportTeamWeeklyReportResult {
  ok: boolean
  // 失败原因（成功为空串）
  error: string
}

// 导出本周周报：向主进程要本周的 Markdown，再触发浏览器下载
export async function exportTeamWeeklyReport(chatId: number, now: number = Date.now()): Promise<ExportTeamWeeklyReportResult> {
  // 窗口里的团队任务 IPC 桥
  const bridge = getTeamTaskBridge()
  if (!bridge) return { ok: false, error: t('当前窗口没有团队任务接口：请从桌面端打开本群查看。') }
  // 本周区间：周一 00:00 到下周一 00:00
  const { from, to } = currentWeekRange(now)
  try {
    // team.report 的响应：周报 Markdown
    const raw = (await bridge.invoke('team.report', { teamId: `sa-group:${chatId}`, actorId: 'lead', payload: { from, to } })) as
      | { ok?: boolean; markdown?: string; error?: string }
      | undefined
    if (!raw?.ok || typeof raw.markdown !== 'string') {
      return { ok: false, error: raw?.error || t('导出团队周报失败') }
    }
    downloadMarkdown(weeklyReportFileName(from), raw.markdown)
    return { ok: true, error: '' }
  } catch (reason) {
    return { ok: false, error: reason instanceof Error && reason.message ? reason.message : t('导出团队周报失败') }
  }
}

// 把 Markdown 文本交给浏览器下载（短命 blob URL，下载触发后尽快释放）
function downloadMarkdown(filename: string, markdown: string): void {
  // Markdown 文本 Blob
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
  // 临时下载地址
  const url = URL.createObjectURL(blob)
  // 隐藏的下载链接：点了即触发下载，随后移除
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
