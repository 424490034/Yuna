// info Filee 文件转换前端 API hooks
// info 全部走 nodeServer POST 通道，查询类手动触发以便控制轮询节奏

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest'
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request'
import type {
  FileeCliSnapshot,
  FileeConvertBody,
  FileeEnginesSnapshot,
  FileeFormatsResponse,
  FileeSettingsResponse,
  FileeTask,
  FileeWatchBody,
} from '../components/settings/tools/filee/filee.types'

// info 空请求体
type EmptyBody = Record<string, never>

// info 查询 CLI 安装状态
export const useFileeCliStatus = () =>
  useRequest<FileeCliSnapshot, EmptyBody>(
    { url: NodeIPCServerUrl.FileeCliStatus, method: 'post' },
    { manual: true },
  )

// info 触发 CLI 下载
export const useFileeCliDownload = () =>
  useRequest<FileeCliSnapshot, EmptyBody>(
    { url: NodeIPCServerUrl.FileeCliDownload, method: 'post' },
    { manual: true },
  )

// info 取消 CLI 下载
export const useFileeCliCancelDownload = () =>
  useRequest<FileeCliSnapshot, EmptyBody>(
    { url: NodeIPCServerUrl.FileeCliCancelDownload, method: 'post' },
    { manual: true },
  )

// info 移除 CLI 运行时
export const useFileeCliRemove = () =>
  useRequest<{ removed: boolean }, EmptyBody>(
    { url: NodeIPCServerUrl.FileeCliRemove, method: 'post' },
    { manual: true },
  )

// info 提交转换任务
export const useFileeConvert = () =>
  useRequest<FileeTask, FileeConvertBody>(
    { url: NodeIPCServerUrl.FileeConvert, method: 'post' },
    { manual: true },
  )

// info 查询任务列表
export const useFileeTaskList = () =>
  useRequest<{ tasks: FileeTask[] }, { limit?: number }>(
    { url: NodeIPCServerUrl.FileeTaskList, method: 'post' },
    { manual: true },
  )

// info 取消任务
export const useFileeTaskCancel = () =>
  useRequest<{ cancelled: boolean }, { taskId: string }>(
    { url: NodeIPCServerUrl.FileeTaskCancel, method: 'post' },
    { manual: true },
  )

// info 提交文件夹监听任务
export const useFileeWatch = () =>
  useRequest<FileeTask, FileeWatchBody>(
    { url: NodeIPCServerUrl.FileeWatch, method: 'post' },
    { manual: true },
  )

// info 读取设置与目录
export const useFileeSettingsGet = () =>
  useRequest<FileeSettingsResponse, EmptyBody>(
    { url: NodeIPCServerUrl.FileeSettingsGet, method: 'post' },
    { manual: true },
  )

// info 保存安装目录
export const useFileeSettingsSave = () =>
  useRequest<FileeSettingsResponse, { installDir?: string; cleanEnabled?: boolean; pdfPreferLibreOffice?: boolean }>(
    { url: NodeIPCServerUrl.FileeSettingsSave, method: 'post' },
    { manual: true },
  )

// info 查询格式清单
export const useFileeFormats = () =>
  useRequest<FileeFormatsResponse, { sources?: string[] }>(
    { url: NodeIPCServerUrl.FileeFormats, method: 'post' },
    { manual: true },
  )

// info 查询引擎清单
export const useFileeEngines = () =>
  useRequest<FileeEnginesSnapshot, EmptyBody>(
    { url: NodeIPCServerUrl.FileeEngines, method: 'post' },
    { manual: true },
  )

// info 安装引擎
export const useFileeEngineInstall = () =>
  useRequest<FileeEnginesSnapshot, { engineId: string }>(
    { url: NodeIPCServerUrl.FileeEngineInstall, method: 'post' },
    { manual: true },
  )

// info 移除引擎
export const useFileeEngineRemove = () =>
  useRequest<FileeEnginesSnapshot, { engineId: string }>(
    { url: NodeIPCServerUrl.FileeEngineRemove, method: 'post' },
    { manual: true },
  )

// info 取消引擎安装
export const useFileeEngineCancel = () =>
  useRequest<FileeEnginesSnapshot, { engineId: string }>(
    { url: NodeIPCServerUrl.FileeEngineCancel, method: 'post' },
    { manual: true },
  )

// info 在文件夹中显示产物
export const useFileeReveal = () =>
  useRequest<{ revealed: boolean }, { filePath: string }>(
    { url: NodeIPCServerUrl.FileeReveal, method: 'post' },
    { manual: true },
  )

// info 原生对话框请求体
export interface YunaWindowPickBody {
  /** 打开或保存模式 */
  mode?: 'open' | 'save'
  /** 选择类型 */
  kind?: 'file' | 'directory'
  /** 是否多选 */
  multi?: boolean
  /** 对话框标题 */
  title?: string
  /** 默认路径 */
  defaultPath?: string
  /** 文件类型过滤 */
  filters?: Array<{ name: string; extensions: string[] }>
}

// info 原生对话框响应
export interface YunaWindowPickResponse {
  /** 是否成功 */
  ok: boolean
  /** 单个路径 */
  path?: string
  /** 多选路径 */
  paths?: string[]
  /** 是否取消 */
  canceled?: boolean
  /** 错误信息 */
  error?: string
}

// info 打开原生文件/目录选择器
export const useYunaWindowPick = () =>
  useRequest<YunaWindowPickResponse, YunaWindowPickBody>(
    { url: NodeIPCServerUrl.YunaWindowPick, method: 'post' },
    { manual: true },
  )
