// info Filee 转换任务端点
// info 暴露 CLI 安装管理与转换任务管理能力，供渲染层 UI 与 MCP 工具共用
// info UI 侧设置/格式/引擎/定位端点见 ./ui

import {
  getFileeCliSnapshot,
  startFileeDownload,
  cancelFileeDownload,
  removeFileeCli,
} from '../../../filee/CliManager'
import {
  getFileeTask,
  listFileeTasks,
  submitFileeConvert,
  cancelFileeTask,
  submitFileeWatch,
  fileeTaskStatusText,
} from '../../../filee/FileeTaskManager'

export {
  settingsGet,
  settingsSave,
  formats,
  engines,
  engineInstall,
  engineCancel,
  engineRemove,
  reveal,
} from './ui'

// info 请求体：转换提交
interface FileeConvertBody {
  sources?: unknown
  target?: unknown
  outputDir?: unknown
  quality?: unknown
}

// info 请求体：任务查询/取消
interface FileeTaskBody {
  taskId?: unknown
  limit?: unknown
}

// info 请求体：watch 提交
interface FileeWatchBody {
  folder?: unknown
  target?: unknown
  outputDir?: unknown
  moveOriginals?: unknown
}

// info 校验字符串数组入参
function parseStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.some((v) => typeof v !== 'string')) {
    throw new Error(`${field} must be a non-empty string array`)
  }
  return value as string[]
}

// info 校验非空字符串入参
function parseString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${field} must be a non-empty string`)
  }
  return value.trim()
}

// info 查询 CLI 安装状态
export async function cliStatus(): Promise<ReturnType<typeof getFileeCliSnapshot>> {
  return getFileeCliSnapshot()
}

// info 触发 CLI 后台下载（非阻塞）
export async function cliDownload(): Promise<ReturnType<typeof getFileeCliSnapshot>> {
  return startFileeDownload()
}

// info 取消 CLI 下载
export async function cliCancelDownload(): Promise<ReturnType<typeof getFileeCliSnapshot>> {
  cancelFileeDownload()
  return getFileeCliSnapshot()
}

// info 删除已安装 CLI（重置）
export async function cliRemove(): Promise<{ removed: boolean }> {
  removeFileeCli()
  return { removed: true }
}

// info 提交转换任务（返回任务记录，taskId 轮询进度）
export async function convert(
  requestData: { requestBody: { body: FileeConvertBody } },
): Promise<ReturnType<typeof submitFileeConvert>> {
  const body = requestData.requestBody.body ?? ({} as FileeConvertBody)
  const task = submitFileeConvert({
    sources: parseStringArray(body.sources, 'sources'),
    target: parseString(body.target, 'target'),
    outputDir: typeof body.outputDir === 'string' && body.outputDir.trim() ? body.outputDir.trim() : undefined,
    quality: typeof body.quality === 'number' && Number.isFinite(body.quality) ? body.quality : undefined,
  })
  return task
}

// info 查询单个任务
export async function taskStatus(
  requestData: { requestBody: { body: FileeTaskBody } },
): Promise<ReturnType<typeof getFileeTask>> {
  const taskId = parseString(requestData.requestBody.body?.taskId, 'taskId')
  const task = getFileeTask(taskId)
  if (!task) throw new Error(`task not found: ${taskId}`)
  return task
}

// info 列出最近任务
export async function taskList(
  requestData: { requestBody: { body?: FileeTaskBody } },
): Promise<{ tasks: Array<ReturnType<typeof listFileeTasks>[number] & { statusText: string }> }> {
  const limitRaw = requestData.requestBody.body?.limit
  const limit = typeof limitRaw === 'number' && Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 20
  const tasks = listFileeTasks(limit)
  return { tasks: tasks.map((t) => ({ ...t, statusText: fileeTaskStatusText(t.status) })) }
}

// info 取消任务
export async function taskCancel(
  requestData: { requestBody: { body: FileeTaskBody } },
): Promise<{ cancelled: boolean }> {
  const taskId = parseString(requestData.requestBody.body?.taskId, 'taskId')
  return { cancelled: cancelFileeTask(taskId) }
}

// info 提交 watch 文件夹监听任务
export async function watch(
  requestData: { requestBody: { body: FileeWatchBody } },
): Promise<ReturnType<typeof submitFileeWatch>> {
  const body = requestData.requestBody.body ?? ({} as FileeWatchBody)
  return submitFileeWatch({
    folder: parseString(body.folder, 'folder'),
    target: parseString(body.target, 'target'),
    outputDir: typeof body.outputDir === 'string' && body.outputDir.trim() ? body.outputDir.trim() : undefined,
    moveOriginals: body.moveOriginals === true,
  })
}
