// info Filee 任务通知核心纯函数
// info 依据任务快照生成系统通知文案与点击定位路径，便于单测与复用

import type { FileeTaskSnapshot } from '../../../shared/types/fileeTask'

// info 通知内容
export interface FileeTaskNotification {
  /** 通知标题 */
  title: string
  /** 通知正文 */
  body: string
  /** 点击通知定位的文件路径 */
  revealPath?: string
}

// info 失败原因最大展示长度
const MAX_REASON_LENGTH = 120

// info 文本安全截断（超长补省略号）
function truncateText(text: string, maxLength: number): string {
  if (maxLength <= 0) return ''
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`
}

// info 统计成功文件数量
function countSucceeded(task: FileeTaskSnapshot): number {
  return task.results.filter((item) => Boolean(item.output) && !item.error).length
}

// info 成功通知定位路径：首个产物优先，回退首个源文件
function resolveSuccessReveal(task: FileeTaskSnapshot): string | undefined {
  const succeeded = task.results.find((item) => Boolean(item.output) && !item.error)
  return succeeded?.output ?? task.sources[0]
}

// info 失败通知定位路径：首个失败源文件优先，回退首个源文件
function resolveFailureReveal(task: FileeTaskSnapshot): string | undefined {
  const failed = task.results.find((item) => Boolean(item.error))
  return failed?.source ?? task.sources[0]
}

/**
 * 构建转换任务通知
 * @param task 任务快照
 * @returns 通知内容；非终态、已取消、非转换任务返回 null
 */
export function buildFileeTaskNotification(task: FileeTaskSnapshot): FileeTaskNotification | null {
  if (task.kind !== 'convert') return null
  if (task.status === 'done') {
    const total = task.sources.length
    const succeeded = countSucceeded(task)
    const destination = task.outputDir ? `，输出到 ${task.outputDir}` : '，输出到原文件目录'
    const revealPath = resolveSuccessReveal(task)
    return {
      title: '文件转换完成',
      body: `成功 ${succeeded}/${total} 个文件转换为 ${task.target.toUpperCase()}${destination}`,
      ...(revealPath ? { revealPath } : {}),
    }
  }
  if (task.status === 'error') {
    const total = task.sources.length
    const succeeded = countSucceeded(task)
    const failed = task.results.find((item) => Boolean(item.error))
    const reason = failed?.error || task.error || '未知错误'
    const suffix = total > 0 ? `（成功 ${succeeded}/${total}）` : ''
    const revealPath = resolveFailureReveal(task)
    return {
      title: '文件转换失败',
      body: `${truncateText(reason, MAX_REASON_LENGTH - suffix.length)}${suffix}`,
      ...(revealPath ? { revealPath } : {}),
    }
  }
  return null
}
